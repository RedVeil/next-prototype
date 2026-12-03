import { isValidClassicAddress } from "xrpl"
import { loadCatalogue } from "../app/match/load"
import { daysUntilDue, listEligibleBuckets, lowestAprPerInvestor } from "../app/match/match"
import { frankfurterRate } from "../app/match/rate"
import { formatGoods } from "../app/portal/format"
import { withClient } from "../app/sandbox/ledger"
import { actingAccount, organisationWallet } from "../ledger/organisation-account"
import { createServiceClient } from "../lib/supabase/service"
import { decode, encode } from "xrpl"
import {
  accountTicketSequences,
  AuctionFailure,
  holderHasMpt,
  innerHashes,
  issuanceFromValidated,
  issuanceOutstanding,
  issuanceOutstandingIfPresent,
  mptIssuanceId,
  openLedgerFee,
  readAccount,
  readTx,
  reserveCovers,
  reserves,
  signedHash,
  submitIdentical,
  transactionResult,
  validatedLedger,
  waitForValidation,
} from "./ledger"
import { notifyClosed, notifyDeclined, notifyFailed, notifyInvites, notifyOffer, notifySettlement, notifyWithdrawn } from "../notify/auction"
import {
  auctionHours,
  bidIsFunded,
  cents,
  chosenBid,
  DEFAULT_AUCTION_HOURS,
  FX_SOURCE,
  quoteInvoice,
  rankBids,
  rlusdCentsFromProceeds,
} from "./price"
import {
  attachBatchSigner,
  AUCTION_TICKET_COUNT,
  buildCloseTransactions,
  buildSequenceCancel,
  buildSetupTransactions,
  buildTransferBatch,
  forSellerSignature,
  innerPaymentKinds,
  ledgerForDeadline,
  SUBMISSION_MARGIN_LEDGERS,
  ticketsFromInner,
} from "./tx"
import { payloadHash, SignatureRejection, verifyBatchAuthorization, verifyWalletSignature, type WalletSignPayload } from "./verify"

type Service = ReturnType<typeof createServiceClient>
type Row = Record<string, unknown>

const OPEN_ROUND = ["setup_pending", "open", "accepting", "submitted"]

function fail(error: unknown, fallback: string) {
  if (error instanceof AuctionFailure || error instanceof SignatureRejection) return error.message
  return error instanceof Error ? error.message : fallback
}

function asNumber(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function dateOnly(value: unknown) {
  const date = String(value ?? "").slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function stamp() {
  return new Date().toISOString()
}

async function organisationParty(supabase: Service, organisationId: string, identityId: string) {
  return actingAccount(supabase, organisationId, identityId)
}

async function sellerDuration(supabase: Service, organisationId: string) {
  const { data, error } = await supabase
    .from("organisations")
    .select("auction_duration_hours")
    .eq("id", organisationId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const hours = asNumber(data?.auction_duration_hours) || DEFAULT_AUCTION_HOURS
  return auctionHours(hours)
}

async function eligibleFor(invoiceId: string, sellerId: string) {
  const rate = await frankfurterRate()
  const catalogue = await loadCatalogue()
  const invoice = catalogue.invoices.find((item) => item.id === invoiceId)
  if (!invoice) throw new AuctionFailure("That invoice is not in the catalogue.")
  const buckets = catalogue.buckets.filter((bucket) => bucket.organisationId !== sellerId)
  return {
    rate,
    invoice,
    eligible: listEligibleBuckets({ today: today(), rate, invoice, buckets }),
  }
}

async function ignoredInvestors(supabase: Service, invoiceId: string) {
  const { data, error } = await supabase.from("auction_ignores").select("investor_organisation_id").eq("invoice_id", invoiceId)
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map((row) => row.investor_organisation_id as string))
}

function feeFor(unit: number, signatures = 1) {
  return String(unit * (1 + signatures))
}

function batchFee(unit: number, innerCount: number) {
  return String(unit * (2 + innerCount + 2))
}

function watchFromBlobs(blobs: string[]) {
  const hashes = blobs.map((blob) => signedHash(blob))
  let lastLedger: number | null = null
  for (const blob of blobs) {
    try {
      const tx = decode(blob) as { LastLedgerSequence?: unknown }
      if (typeof tx.LastLedgerSequence !== "number") continue
      lastLedger = lastLedger === null ? tx.LastLedgerSequence : Math.min(lastLedger, tx.LastLedgerSequence)
    } catch {
      // Keep watching with the hashes we already have.
    }
  }
  return { hashes, lastLedger }
}

export async function setAuctionDuration(organisationId: string, hours: number) {
  try {
    const duration = auctionHours(hours)
    const supabase = createServiceClient()
    const { error } = await supabase
      .from("organisations")
      .update({ auction_duration_hours: duration })
      .eq("id", organisationId)
    if (error) return { error: error.message }
    return { message: `Auctions run for ${duration} hours.` }
  } catch (error) {
    return { error: fail(error, "The auction length could not be saved.") }
  }
}

export async function openRound(organisationId: string, identityId: string, invoiceId: string) {
  try {
    const supabase = createServiceClient()
    const invoice = await supabase
      .from("organisation_invoices")
      .select("id, seller_organisation_id, buyer_organisation_id, repaid, due_date, face_value, currency, document_id, mpt_issuance_id")
      .eq("id", invoiceId)
      .maybeSingle()
    if (invoice.error) return { error: invoice.error.message }
    const row = invoice.data
    if (!row || row.seller_organisation_id !== organisationId) return { error: "That invoice belongs to another seller." }
    if (row.buyer_organisation_id) return { error: "This invoice is already sold." }
    if (row.repaid) return { error: "This invoice is already repaid." }
    const days = daysUntilDue(today(), String(row.due_date ?? ""))
    if (days === null) return { error: "This invoice has no due date." }

    const existing = await supabase
      .from("auction_rounds")
      .select("id, status, setup_unsigned, setup_signed")
      .eq("invoice_id", invoiceId)
      .in("status", OPEN_ROUND)
      .maybeSingle()
    if (existing.error) return { error: existing.error.message }
    const pendingId = existing.data?.status === "setup_pending" ? (existing.data.id as string) : null
    if (pendingId) {
      if (existing.data?.setup_signed) {
        const finished = await recordSetup(organisationId, identityId, pendingId, [])
        return { ...finished, roundId: pendingId }
      }
      const stored = storedTransactions(existing.data?.setup_unsigned)
      if (stored.length === 1) {
        const current = await withClient((client) => validatedLedger(client))
        const last = closeLastLedger(stored)
        if (last !== null && last > current) {
          return { roundId: pendingId, transactions: stored, message: "Sign the auction setup." }
        }
      }
    } else if (existing.data) {
      return { error: "This invoice already has an auction." }
    } else if (days < 0) {
      return { error: "This invoice is overdue." }
    }

    const party = await organisationParty(supabase, organisationId, identityId)
    const duration = await sellerDuration(supabase, organisationId)
    const { eligible } = await eligibleFor(invoiceId, organisationId)
    const ignored = await ignoredInvestors(supabase, invoiceId)
    const invited = eligible.filter((bucket) => !ignored.has(bucket.organisationId))
    if (invited.length === 0) return { error: "No eligible mandate can be invited." }
    const bucketIds = invited.map((bucket) => bucket.bucketId)

    const prepared = await withClient(async (client) => {
      const account = await readAccount(client, party.account, "seller")
      const unit = await openLedgerFee(client)
      const ledger = await validatedLedger(client)
      const reserve = await reserves(client)
      const reuse = typeof row.mpt_issuance_id === "string" && /^[0-9A-Fa-f]{48}$/.test(row.mpt_issuance_id)
      if (reuse) {
        const issuanceId = String(row.mpt_issuance_id)
        const outstanding = await issuanceOutstanding(client, issuanceId)
        if (outstanding !== 0) throw new AuctionFailure("This invoice's MPT is already outstanding.")
      }
      const needsTrust = account.rlusdLimitCents === null
      console.log("ledger open", ledger)
      const setup = buildSetupTransactions({
        seller: party.account,
        accountSequence: account.sequence,
        needsTrust,
        reuseIssuance: reuse,
        unit,
        lastLedger: ledger + SUBMISSION_MARGIN_LEDGERS,
      })
      const extra = AUCTION_TICKET_COUNT + (needsTrust ? 1 : 0) + (reuse ? 0 : 1)
      const feeDrops = setup.transactions.reduce((sum, tx) => sum + Number(tx.Fee), 0)
      if (!reserveCovers(account.balanceDrops, account.ownerCount, extra, reserve.base, reserve.increment, feeDrops)) {
        throw new AuctionFailure("The seller multisig does not have the XRP reserve for this auction.")
      }
      return {
        setup,
        reuseIssuanceId: reuse ? String(row.mpt_issuance_id).toUpperCase() : null,
        seller: party.account,
        signer: party.wallet,
      }
    })

    const setupUnsigned = {
      transactions: prepared.setup.transactions,
      sequences: prepared.setup.sequences,
      bucketIds,
      reuseIssuanceId: prepared.reuseIssuanceId,
      signer: prepared.signer,
    }
    if (pendingId) {
      const updated = await supabase
        .from("auction_rounds")
        .update({
          seller_account: prepared.seller,
          setup_unsigned: setupUnsigned,
          updated_at: stamp(),
        })
        .eq("id", pendingId)
        .eq("status", "setup_pending")
        .is("setup_signed", null)
        .select("id")
      if (updated.error) return { error: updated.error.message }
      if (!updated.data?.length) {
        const finished = await recordSetup(organisationId, identityId, pendingId, [])
        return { ...finished, roundId: pendingId }
      }
      return {
        roundId: pendingId,
        transactions: prepared.setup.transactions,
        message: "Sign the auction setup.",
      }
    }
    const inserted = await supabase
      .from("auction_rounds")
      .insert({
        invoice_id: invoiceId,
        seller_organisation_id: organisationId,
        status: "setup_pending",
        duration_hours: duration,
        seller_account: prepared.seller,
        setup_unsigned: setupUnsigned,
      })
      .select("id")
      .single()
    if (inserted.error) return { error: inserted.error.message }
    return {
      roundId: inserted.data.id as string,
      transactions: prepared.setup.transactions,
      message: "Sign the auction setup.",
    }
  } catch (error) {
    return { error: fail(error, "The auction could not be opened.") }
  }
}

async function sellerAccount(supabase: Service, organisationId: string, fallback: string) {
  if (fallback && isValidClassicAddress(fallback)) return fallback
  return organisationWallet(supabase, organisationId)
}

export async function recordSetup(organisationId: string, identityId: string | null, roundId: string, payloads: WalletSignPayload[]) {
  try {
    const supabase = createServiceClient()
    const round = await ownedRound(supabase, organisationId, roundId)
    if (round.status !== "setup_pending") return { error: "This auction is not waiting for setup." }
    const stored = round.setup_unsigned as {
      transactions?: Row[]
      sequences?: { innerTicket: number; outerTickets: number[]; issuanceSequence: number }
      bucketIds?: string[]
      reuseIssuanceId?: string | null
      signer?: string
    }
    const unsigned = stored.transactions ?? []
    let blobs = Array.isArray(round.setup_signed) ? (round.setup_signed as string[]) : []
    let account =
      typeof round.seller_account === "string" && round.seller_account
        ? round.seller_account
        : await sellerAccount(supabase, organisationId, "")
    if (round.setup_signed == null) {
      if (!identityId) return { error: "Sign the auction setup." }
      if (payloads.length !== unsigned.length) return { error: "Sign every setup transaction." }
      const party = await organisationParty(supabase, organisationId, identityId)
      account = party.account
      blobs = payloads.map((payload, index) => {
        const expected = unsigned[index]
        const verified = verifyWalletSignature(payload, {
          account: party.account,
          signer: party.wallet,
          unsigned: expected,
          lastLedger: Number(expected.LastLedgerSequence),
        })
        return typeof payload.tx_blob === "string" && payload.tx_blob ? payload.tx_blob : encode(verified.transaction as never)
      })
      const saved = await supabase
        .from("auction_rounds")
        .update({ setup_signed: blobs, updated_at: stamp() })
        .eq("id", roundId)
        .eq("status", "setup_pending")
        .is("setup_signed", null)
        .select("id")
      if (saved.error) return { error: saved.error.message }
      if (!saved.data?.length) return recordSetup(organisationId, identityId, roundId, [])
    } else {
      account = await sellerAccount(supabase, organisationId, account)
    }

    const results = await withClient(async (client) => {
      const submitted = []
      for (const blob of blobs) submitted.push(await submitIdentical(client, blob))
      return submitted
    })
    const watch = watchFromBlobs(blobs)
    if (results.some((result) => result.kind === "unknown" || result.kind === "pending")) {
      return { message: "Setup is signed. Waiting for the ledger.", pending: true, ...watch }
    }
    const failed = results.find((result) => result.kind === "failed")
    if (failed && failed.kind === "failed") {
      await supabase
        .from("auction_rounds")
        .update({ status: "failed", failure_reason: failed.reason, updated_at: stamp() })
        .eq("id", roundId)
        .eq("status", "setup_pending")
      return { error: failed.reason }
    }

    const validatedResults = results.flatMap((result) => (result.kind === "validated" ? [result] : []))
    if (validatedResults.length !== results.length) {
      return { message: "Setup is signed. Waiting for the ledger.", pending: true, ...watch }
    }
    const validated = await withClient(async (client) => {
      const txs = []
      for (const result of validatedResults) {
        const waited = result.tx ?? (await waitForValidation(client, result.hash))
        if (!waited || transactionResult(waited) !== "tesSUCCESS") {
          return null
        }
        txs.push(waited)
      }
      return txs
    })
    if (!validated) return { message: "Setup is signed. Waiting for the ledger.", pending: true, ...watch }

    // The outer batch is tesSUCCESS even when an inner transaction does not apply.
    const applied = await withClient(async (client) => {
      const rows: { meta?: unknown; tx_json?: unknown }[] = []
      for (const tx of validated) {
        if (ledgerTransactionType(tx) !== "Batch") rows.push(tx)
      }
      for (const blob of blobs) {
        for (const hash of innerHashes(blob)) {
          const inner = await waitForValidation(client, hash)
          const result = inner ? transactionResult(inner) : null
          if (!inner?.validated || result !== "tesSUCCESS") {
            return {
              rows: null,
              error: result ? `The auction setup result was ${result}.` : "The auction setup did not apply.",
            }
          }
          rows.push(inner)
        }
      }
      return { rows, error: null }
    })
    if (!applied?.rows) {
      const reason = applied?.error ?? "The auction setup did not apply."
      await supabase
        .from("auction_rounds")
        .update({ status: "failed", failure_reason: reason, updated_at: stamp() })
        .eq("id", roundId)
        .eq("status", "setup_pending")
      return { error: reason }
    }

    const createTx = applied.rows.find((tx) => ledgerTransactionType(tx) === "MPTokenIssuanceCreate")
    let issuanceId = stored.reuseIssuanceId ? stored.reuseIssuanceId.toUpperCase() : null
    if (!issuanceId) {
      if (!createTx) return { error: "The MPT create did not validate." }
      issuanceId = issuanceFromValidated(createTx, account)
      const createJson = createTx.tx_json as { Sequence?: number }
      if (!issuanceId && typeof createJson.Sequence === "number") issuanceId = mptIssuanceId(createJson.Sequence, account)
      if (!issuanceId) return { error: "The MPT issuance id was not in the validated create." }
    }

    const ticketTx = applied.rows.find((tx) => ledgerTransactionType(tx) === "TicketCreate")
    const ticketJson = ticketTx?.tx_json as { Sequence?: number; TicketCount?: number } | undefined
    if (!ticketTx || ticketJson?.TicketCount !== AUCTION_TICKET_COUNT || !Number.isInteger(ticketJson.Sequence)) {
      if (issuanceId) {
        await supabase.from("organisation_invoices").update({ mpt_issuance_id: issuanceId }).eq("id", round.invoice_id).is("mpt_issuance_id", null)
      }
      await supabase
        .from("auction_rounds")
        .update({
          status: "failed",
          failure_reason: "This setup has no shared tickets. Request quotes again.",
          issuance_id: issuanceId,
          updated_at: stamp(),
        })
        .eq("id", roundId)
        .eq("status", "setup_pending")
      return { error: "This setup has no shared tickets. Request quotes again." }
    }
    const sharedInner = Number(ticketJson.Sequence) + 1

    const deadline = new Date(Date.now() + asNumber(round.duration_hours) * 60 * 60 * 1000).toISOString()
    const recorded = await supabase
      .from("auction_rounds")
      .update({
        deadline,
        issuance_id: issuanceId,
        seller_account: account,
        shared_inner_ticket: sharedInner,
        updated_at: stamp(),
      })
      .eq("id", roundId)
      .eq("status", "setup_pending")
      .select("id")
    if (recorded.error) return { error: recorded.error.message }
    if (!recorded.data?.length) return { message: "The auction is open." }

    await supabase.from("organisation_invoices").update({ mpt_issuance_id: issuanceId }).eq("id", round.invoice_id).is("mpt_issuance_id", null)

    const { eligible, invoice } = await eligibleFor(String(round.invoice_id), organisationId)
    const ignored = await ignoredInvestors(supabase, String(round.invoice_id))
    const wanted = new Set(stored.bucketIds ?? [])
    const invitations = lowestAprPerInvestor(
      eligible.filter((bucket) => wanted.has(bucket.bucketId) && !ignored.has(bucket.organisationId)),
    )
    if (invitations.length === 0) {
      await supabase
        .from("auction_rounds")
        .update({ status: "failed", failure_reason: "No eligible mandate remained.", updated_at: stamp() })
        .eq("id", roundId)
      return { error: "No eligible mandate remained." }
    }
    const invitationRows = invitations.map((bucket) => ({
      round_id: roundId,
      invoice_id: round.invoice_id,
      investor_organisation_id: bucket.organisationId,
      bucket_id: bucket.bucketId,
      state: "invited",
    }))
    const created = await supabase.from("auction_invitations").insert(invitationRows).select("id, investor_organisation_id, bucket_id")
    if (created.error && created.error.code !== "23505") return { error: created.error.message }
    const notices = (created.data ?? []).map((invitation) => {
      const bucket = invitations.find((item) => item.bucketId === invitation.bucket_id)
      return {
        organisation_id: invitation.investor_organisation_id,
        invoice_id: round.invoice_id,
        round_id: roundId,
        invitation_id: invitation.id,
        body: `${invoice.documentId} matches ${bucket?.label ?? "a mandate"}.`,
      }
    })
    if (notices.length > 0) {
      const noticeInsert = await supabase.from("auction_notices").insert(notices)
      if (noticeInsert.error) return { error: noticeInsert.error.message }
    }
    const opened = await supabase
      .from("auction_rounds")
      .update({ status: "open", updated_at: stamp() })
      .eq("id", roundId)
      .eq("status", "setup_pending")
      .select("id")
    if (opened.error) return { error: opened.error.message }
    if (opened.data?.length) {
      const createdInvites = created.data ?? []
      const invites = createdInvites.length
        ? createdInvites.map((invitation) => {
            const bucket = invitations.find((item) => item.bucketId === invitation.bucket_id)
            return {
              organisationId: String(invitation.investor_organisation_id),
              mandate: bucket?.label ?? "a mandate",
            }
          })
        : invitations.map((bucket) => ({
            organisationId: bucket.organisationId,
            mandate: bucket.label ?? "a mandate",
          }))
      await notifyInvites(invoice.documentId, invites)
    }
    return { message: `Auction open. ${invitations.length} invitations sent.` }
  } catch (error) {
    return { error: fail(error, "The auction setup could not be recorded.") }
  }
}

async function ownedRound(supabase: Service, organisationId: string, roundId: string) {
  const { data, error } = await supabase.from("auction_rounds").select("*").eq("id", roundId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data || data.seller_organisation_id !== organisationId) throw new AuctionFailure("That auction belongs to another seller.")
  return data
}

type PreparedBid = {
  invitationId: string
  investorId: string
  signer: string
  account: string
  seller: string
  quote: {
    apr: number
    discount: number
    proceeds: number
    rlusd: number
    rlusdCents: number
    rate: number
    source: string
    quotedAt: string
    days: number
    currency: string
    bucketName: string
  }
  batch: Row
  outerTicket: number
  flags: number
  txIDs: string[]
  investorSequence: number
}

export async function prepareBid(organisationId: string, identityId: string, invitationId: string, rlusd?: number | null) {
  try {
    const supabase = createServiceClient()
    const invitation = await investorInvitation(supabase, organisationId, invitationId)
    if (invitation.state !== "invited") return { error: "This invitation is closed." }
    const round = invitation.round as Row
    if (round.status !== "open") return { error: "This auction is not open." }
    if (new Date(String(round.deadline)).getTime() <= Date.now()) return { error: "This auction has ended." }
    const existingOffer = await supabase
      .from("invoice_offers")
      .select("id")
      .eq("invitation_id", invitationId)
      .eq("status", "signed")
      .maybeSingle()
    if (existingOffer.error) return { error: existingOffer.error.message }
    if (existingOffer.data) return { error: "This bid is already signed." }

    const party = await organisationParty(supabase, organisationId, identityId)
    const bucket = await supabase.from("organisation_buckets").select("apr, name").eq("id", invitation.bucket_id).maybeSingle()
    if (bucket.error) return { error: bucket.error.message }
    const invoice = await supabase
      .from("organisation_invoices")
      .select("face_value, currency, due_date")
      .eq("id", invitation.invoice_id)
      .maybeSingle()
    if (invoice.error) return { error: invoice.error.message }
    const days = daysUntilDue(today(), String(invoice.data?.due_date ?? ""))
    if (days === null || days < 0) return { error: "This invoice can no longer be priced." }
    const currency = String(invoice.data?.currency ?? "")
    const rate = currency.trim().toUpperCase() === "BRL" ? await frankfurterRate() : 1
    const quote = chosenBid({
      face: asNumber(invoice.data?.face_value),
      apr: asNumber(bucket.data?.apr),
      days,
      rate,
      currency,
      rlusd,
    })
    if ("error" in quote) return quote
    const quotedAt = stamp()
    const issuanceId = String(round.issuance_id ?? "")
    if (!/^[0-9A-Fa-f]{48}$/.test(issuanceId)) return { error: "This auction has no invoice token." }
    const sharedInner = asNumber(round.shared_inner_ticket)
    if (!Number.isInteger(sharedInner) || sharedInner <= 0) return { error: "This auction has no shared ticket." }
    const tickets = ticketsFromInner(sharedInner)

    const built = await withClient(async (client) => {
      const sellerAccount = String(round.seller_account)
      const [investor, sellerAccountState] = await Promise.all([
        readAccount(client, party.account, "investor"),
        readAccount(client, sellerAccount, "seller"),
      ])
      if (investor.rlusdCents < quote.rlusdCents) throw new AuctionFailure("The wallet does not have enough RLUSD for this bid.")
      const authorized = await holderHasMpt(client, party.account, issuanceId)
      const unit = await openLedgerFee(client)
      const ledger = await validatedLedger(client)
      const deadline = new Date(String(round.deadline)).getTime()
      const sellerPreauth = sellerAccountState.depositAuth && !sellerAccountState.preauthorized.has(party.account)
      const investorPreauth = investor.depositAuth && !investor.preauthorized.has(sellerAccount)
      const authorize = !authorized
      const rawCount = 2 + (sellerPreauth ? 1 : 0) + (investorPreauth ? 1 : 0) + (authorize ? 1 : 0)
      const batch = buildTransferBatch({
        seller: sellerAccount,
        investor: party.account,
        issuanceId,
        rlusd: quote.rlusd,
        outerTicket: tickets.outerTicket,
        innerTicket: tickets.innerTicket,
        preauthTicket: tickets.preauthTicket,
        sellerSequence: sellerAccountState.sequence,
        investorSequence: investor.sequence,
        sellerPreauth,
        investorPreauth,
        authorize,
        lastLedger: ledgerForDeadline(ledger, Date.now(), deadline),
        fee: batchFee(unit, rawCount),
      })
      const reserve = await reserves(client)
      const extra = (investorPreauth ? 1 : 0) + (authorize ? 1 : 0) + 1
      if (!reserveCovers(investor.balanceDrops, investor.ownerCount, extra, reserve.base, reserve.increment, 0)) {
        throw new AuctionFailure("The investor multisig does not have the XRP reserve for this bid.")
      }
      return batch
    })

    const prepared: PreparedBid = {
      invitationId,
      investorId: organisationId,
      signer: party.wallet,
      account: party.account,
      seller: String(round.seller_account),
      quote: {
        apr: asNumber(bucket.data?.apr),
        discount: quote.discount,
        proceeds: quote.proceeds,
        rlusd: quote.rlusd,
        rlusdCents: quote.rlusdCents,
        rate,
        source: currency.trim().toUpperCase() === "BRL" ? FX_SOURCE : "par",
        quotedAt,
        days,
        currency,
        bucketName: String(bucket.data?.name ?? "Mandate"),
      },
      batch: built.tx,
      outerTicket: tickets.outerTicket,
      flags: Number(built.tx.Flags),
      txIDs: built.txIDs,
      investorSequence: built.investorSequence,
    }
    const saved = await supabase
      .from("auction_invitations")
      .update({ prepared, updated_at: stamp() })
      .eq("id", invitationId)
      .eq("investor_organisation_id", organisationId)
      .select("id")
    if (saved.error) return { error: saved.error.message }
    return {
      invitationId,
      batch: prepared.batch,
      quote: prepared.quote,
      account: prepared.account,
      network: process.env.XRPL_NETWORK === "testnet" || process.env.XRPL_NETWORK === "devnet"
        ? process.env.XRPL_NETWORK
        : "mainnet",
    }
  } catch (error) {
    return { error: fail(error, "The bid could not be prepared.") }
  }
}

export async function storeSignedBid(
  organisationId: string,
  identityId: string,
  invitationId: string,
  bidPayload: WalletSignPayload | null,
) {
  try {
    const supabase = createServiceClient()
    const party = await organisationParty(supabase, organisationId, identityId)
    const invitation = await investorInvitation(supabase, organisationId, invitationId)
    const prepared = invitation.prepared as PreparedBid | null
    if (!prepared || prepared.investorId !== organisationId || prepared.account !== party.account) {
      return { error: "Prepare the bid again." }
    }
    if (!bidPayload) return { error: "Sign the bid." }
    const authorization = verifyBatchAuthorization(bidPayload, {
      outerAccount: prepared.seller,
      outerSequence: prepared.outerTicket,
      flags: prepared.flags,
      txIDs: prepared.txIDs,
      batchAccount: prepared.account,
      signer: party.wallet,
    })
    const inserted = await supabase
      .from("invoice_offers")
      .insert({
        round_id: invitation.round_id,
        invitation_id: invitationId,
        invoice_id: invitation.invoice_id,
        investor_organisation_id: organisationId,
        bucket_id: invitation.bucket_id,
        apr: prepared.quote.apr,
        brl_discount: prepared.quote.discount,
        brl_proceeds: prepared.quote.proceeds,
        rlusd_amount: prepared.quote.rlusd,
        fx_rate: prepared.quote.rate,
        fx_source: prepared.quote.source,
        fx_quoted_at: prepared.quote.quotedAt,
        payload_hash: payloadHash(prepared.batch),
        signed_authorization: authorization,
        unsigned_tx: prepared.batch,
        investor_sequence: prepared.investorSequence,
        status: "signed",
        signed_at: prepared.quote.quotedAt,
      })
      .select("id")
      .single()
    if (inserted.error) return { error: inserted.error.message }
    await supabase
      .from("auction_invitations")
      .update({ prepared: null, updated_at: stamp() })
      .eq("id", invitationId)
    await notifyOffer(String(invitation.round_id), prepared.quote.rlusd)
    return {
      message: "Bid signed. The RLUSD stays in your wallet until the seller accepts.",
      offerId: inserted.data.id as string,
    }
  } catch (error) {
    return { error: fail(error, "The bid could not be stored.") }
  }
}

async function investorInvitation(supabase: Service, organisationId: string, invitationId: string) {
  const { data, error } = await supabase
    .from("auction_invitations")
    .select("*, round:auction_rounds(*)")
    .eq("id", invitationId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data || data.investor_organisation_id !== organisationId) throw new AuctionFailure("That invitation belongs to another investor.")
  const ignored = await supabase
    .from("auction_ignores")
    .select("invoice_id")
    .eq("investor_organisation_id", organisationId)
    .eq("invoice_id", data.invoice_id)
    .maybeSingle()
  if (ignored.error) throw new Error(ignored.error.message)
  if (ignored.data) throw new AuctionFailure("This invoice is ignored.")
  return data
}

export async function declineInvitation(organisationId: string, invitationId: string) {
  try {
    const supabase = createServiceClient()
    const invitation = await investorInvitation(supabase, organisationId, invitationId)
    const declined = await supabase
      .from("auction_invitations")
      .update({ state: "declined", updated_at: stamp() })
      .eq("id", invitation.id)
      .eq("state", "invited")
      .select("id")
    if (declined.error) return { error: declined.error.message }
    if (declined.data?.length) {
      await notifyDeclined(String(invitation.round_id), String(invitation.invoice_id), organisationId)
    }
    return { message: "Invitation declined." }
  } catch (error) {
    return { error: fail(error, "The invitation could not be declined.") }
  }
}

export async function ignoreInvoice(organisationId: string, invitationId: string) {
  try {
    const supabase = createServiceClient()
    const invitation = await investorInvitation(supabase, organisationId, invitationId)
    const ignored = await supabase.from("auction_ignores").insert({
      investor_organisation_id: organisationId,
      invoice_id: invitation.invoice_id,
    })
    if (ignored.error && ignored.error.code !== "23505") return { error: ignored.error.message }
    const { error } = await supabase
      .from("auction_invitations")
      .update({ state: "ignored", updated_at: stamp() })
      .eq("id", invitation.id)
    if (error) return { error: error.message }
    return { message: "This invoice is hidden for your organisation." }
  } catch (error) {
    return { error: fail(error, "The invoice could not be ignored.") }
  }
}

export async function preparePull(organisationId: string, identityId: string, offerId: string) {
  try {
    const supabase = createServiceClient()
    const offer = await ownedOffer(supabase, organisationId, offerId)
    if (offer.status !== "signed" && offer.status !== "failed") return { error: "This bid cannot be cancelled." }
    const round = await supabase.from("auction_rounds").select("status, deadline").eq("id", offer.round_id).maybeSingle()
    if (round.error) return { error: round.error.message }
    if (round.data?.status !== "open") return { error: "The seller has already accepted a bid." }
    if (new Date(String(round.data.deadline)).getTime() <= Date.now()) return { error: "This auction has ended." }
    if (offer.investor_sequence == null) return { error: "This bid has no payment sequence." }
    const party = await organisationParty(supabase, organisationId, identityId)
    const cancel = await withClient(async (client) => {
      const unit = await openLedgerFee(client)
      const ledger = await validatedLedger(client)
      return buildSequenceCancel({
        account: party.account,
        sequence: asNumber(offer.investor_sequence),
        fee: feeFor(unit),
        lastLedger: ledger + SUBMISSION_MARGIN_LEDGERS,
      })
    })
    return { offerId, transaction: cancel }
  } catch (error) {
    return { error: fail(error, "The cancellation could not be prepared.") }
  }
}

export async function storePull(organisationId: string, identityId: string, offerId: string, payload: WalletSignPayload) {
  try {
    const supabase = createServiceClient()
    const offer = await ownedOffer(supabase, organisationId, offerId)
    if (offer.status !== "signed" && offer.status !== "failed") return { error: "This bid cannot be cancelled." }
    const party = await organisationParty(supabase, organisationId, identityId)
    const signed = payload.tx_json && typeof payload.tx_json === "object" ? payload.tx_json : null
    const transaction = (signed ?? (payload.tx_blob ? (decode(payload.tx_blob) as Row) : null)) as Row | null
    if (!transaction || transaction.TransactionType !== "AccountSet") return { error: "Sign the cancellation of this bid." }
    if (Number(transaction.Sequence) !== asNumber(offer.investor_sequence)) {
      return { error: "The cancellation does not use this bid's sequence." }
    }
    if (transaction.Account !== party.account) return { error: "The cancellation is for a different account." }
    const verified = verifyWalletSignature(payload, {
      account: party.account,
      signer: party.wallet,
      unsigned: transaction,
      lastLedger: Number(transaction.LastLedgerSequence),
    })
    const blob = typeof payload.tx_blob === "string" && payload.tx_blob ? payload.tx_blob : encode(verified.transaction as never)
    await supabase.from("invoice_offers").update({ cancel_blob: blob }).eq("id", offerId).in("status", ["signed", "failed"])
    return finishPull(organisationId, offerId)
  } catch (error) {
    return { error: fail(error, "The bid could not be cancelled.") }
  }
}

export async function finishPull(organisationId: string, offerId: string) {
  try {
    const supabase = createServiceClient()
    const offer = await ownedOffer(supabase, organisationId, offerId)
    if (offer.status === "pulled") {
      return { message: "Bid cancelled. The signed payment can no longer be included." }
    }
    if (offer.status !== "signed" && offer.status !== "failed") return { error: "This bid cannot be cancelled." }
    const blob = typeof offer.cancel_blob === "string" ? offer.cancel_blob : ""
    if (!blob) return { error: "Sign the cancellation of this bid." }
    const watch = watchFromBlobs([blob])
    const submitted = await withClient((client) => submitIdentical(client, blob))
    if (submitted.kind === "failed") return { error: submitted.reason }
    if (submitted.kind === "unknown" || submitted.kind === "pending") {
      const validated = submitted.kind === "pending" ? await withClient((client) => waitForValidation(client, submitted.hash)) : null
      if (!validated || transactionResult(validated) !== "tesSUCCESS") {
        return { message: "The cancellation is waiting for a ledger.", pending: true, ...watch }
      }
    }
    const pulled = await supabase
      .from("invoice_offers")
      .update({ status: "pulled" })
      .eq("id", offerId)
      .in("status", ["signed", "failed"])
      .select("id")
    if (pulled.error) return { error: pulled.error.message }
    if (pulled.data?.length) await notifyWithdrawn(String(offer.round_id), String(offer.invoice_id))
    return { message: "Bid cancelled. The signed payment can no longer be included.", ...watch }
  } catch (error) {
    return { error: fail(error, "The bid could not be cancelled.") }
  }
}

async function ownedOffer(supabase: Service, organisationId: string, offerId: string) {
  const { data, error } = await supabase.from("invoice_offers").select("*").eq("id", offerId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data || data.investor_organisation_id !== organisationId) throw new AuctionFailure("That bid belongs to another investor.")
  return data
}

export async function prepareAccept(organisationId: string, identityId: string, roundId: string) {
  try {
    const supabase = createServiceClient()
    const round = await ownedRound(supabase, organisationId, roundId)
    if (round.status !== "open") return { error: "This auction is not open for acceptance." }
    if (new Date(String(round.deadline)).getTime() <= Date.now()) return { error: "This auction has ended." }
    const issuanceId = String(round.issuance_id ?? "")
    if (!/^[0-9A-Fa-f]{48}$/.test(issuanceId)) return { error: "This auction has no invoice token." }
    const offers = await supabase
      .from("invoice_offers")
      .select("id, investor_organisation_id, rlusd_amount, signed_at, unsigned_tx, signed_authorization")
      .eq("round_id", roundId)
      .eq("status", "signed")
    if (offers.error) return { error: offers.error.message }
    const ranked = rankBids(
      (offers.data ?? []).flatMap((offer) => {
        const authorization = batchAuthorization(offer.signed_authorization)
        const unsigned = offer.unsigned_tx as Row | null
        if (!authorization || !unsigned || unsigned.TransactionType !== "Batch") return []
        const payments = innerPaymentKinds(unsigned)
        if (!payments.mpt || !payments.rlusd) return []
        return [
          {
            ...offer,
            id: offer.id as string,
            investorId: offer.investor_organisation_id as string,
            rlusdCents: Math.round(asNumber(offer.rlusd_amount) * 100),
            signedAt: String(offer.signed_at),
            authorization,
            unsigned,
          },
        ]
      }),
    )
    const seller = await organisationParty(supabase, organisationId, identityId)
    const chosen = await withClient(async (client) => {
      for (const offer of ranked) {
        const investor = await investorAccount(supabase, offer.investorId)
        const account = await readAccount(client, investor, "investor")
        const others = await supabase
          .from("invoice_offers")
          .select("rlusd_amount")
          .eq("investor_organisation_id", offer.investorId)
          .eq("status", "signed")
          .neq("id", offer.id)
        if (others.error) throw new Error(others.error.message)
        const otherSignedCents = (others.data ?? []).reduce((sum, row) => sum + Math.round(asNumber(row.rlusd_amount) * 100), 0)
        if (!bidIsFunded({ bidCents: offer.rlusdCents, balanceCents: account.rlusdCents, otherSignedCents })) continue
        return { ...offer, investor }
      }
      return null
    })
    if (!chosen) return { error: "No signed bid still has enough RLUSD." }
    const transaction = await withClient(async (client) => {
      const account = await readAccount(client, seller.account, "seller")
      const unit = await openLedgerFee(client)
      const ledger = await validatedLedger(client)
      const rawTxs = Array.isArray(chosen.unsigned.RawTransactions) ? chosen.unsigned.RawTransactions : []
      const sellerPreauth = rawTxs.some((item) => {
        const innerTx = (item as { RawTransaction?: Row } | null)?.RawTransaction
        return innerTx?.TransactionType === "DepositPreauth" && innerTx.Account === seller.account
      })
      const fee = batchFee(unit, rawTxs.length)
      const reserve = await reserves(client)
      if (!reserveCovers(account.balanceDrops, account.ownerCount, sellerPreauth ? 1 : 0, reserve.base, reserve.increment, Number(fee))) {
        throw new AuctionFailure("The seller multisig does not have the XRP reserve for this acceptance.")
      }
      const refreshed = {
        ...chosen.unsigned,
        Fee: fee,
        LastLedgerSequence: ledgerForDeadline(ledger, Date.now(), new Date(String(round.deadline)).getTime()),
      }
      return forSellerSignature(attachBatchSigner(refreshed, chosen.authorization))
    })
    const payments = innerPaymentKinds(transaction)
    if (!payments.mpt || !payments.rlusd) return { error: "The acceptance is missing a payment." }
    return { offerId: chosen.id, transaction, payloadHash: payloadHash(transaction) }
  } catch (error) {
    return { error: fail(error, "The winning bid could not be prepared.") }
  }
}

async function investorAccount(supabase: Service, organisationId: string) {
  return organisationWallet(supabase, organisationId)
}

export async function storeAcceptance(organisationId: string, identityId: string, roundId: string, offerId: string, payload: WalletSignPayload) {
  try {
    const prepared = await prepareAccept(organisationId, identityId, roundId)
    if ("error" in prepared || !("transaction" in prepared)) return prepared
    if (prepared.offerId !== offerId) return { error: "A different bid is now the best funded bid." }
    const supabase = createServiceClient()
    const party = await organisationParty(supabase, organisationId, identityId)
    const round = await ownedRound(supabase, organisationId, roundId)
    const verified = verifyWalletSignature(payload, {
      account: party.account,
      signer: party.wallet,
      unsigned: prepared.transaction as Row,
      lastLedger: Number((prepared.transaction as Row).LastLedgerSequence),
    })
    const blob = typeof payload.tx_blob === "string" && payload.tx_blob ? payload.tx_blob : encode(verified.transaction as never)
    const offer = await supabase.from("invoice_offers").select("*").eq("id", offerId).maybeSingle()
    if (offer.error) return { error: offer.error.message }
    if (!offer.data) return { error: "That bid was not found." }
    const inserted = await supabase
      .from("sale_orders")
      .insert({
        invoice_id: offer.data.invoice_id,
        seller_organisation_id: organisationId,
        buyer_organisation_id: offer.data.investor_organisation_id,
        buyer_bucket_id: offer.data.bucket_id,
        offer_rlusd: offer.data.rlusd_amount,
        face_rlusd: offer.data.rlusd_amount,
        sold_price: offer.data.brl_proceeds,
        sold_date: today(),
        status: "accepting",
        expires_at: round.deadline,
        signed_blob: blob,
        tx_hash: signedHash(blob),
        last_ledger_sequence: Number((prepared.transaction as Row).LastLedgerSequence),
        inner_hashes: innerHashes(blob),
        mpt_issuance_id: round.issuance_id,
        offer_id: offerId,
        unsigned_tx: prepared.transaction,
      })
      .select("id")
      .single()
    if (inserted.error) return { error: inserted.error.message }
    await supabase.from("auction_rounds").update({ status: "accepting", updated_at: stamp() }).eq("id", roundId).eq("status", "open")
    await reconcileAuctions()
    const watch = watchFromBlobs([blob])
    return {
      message: "The acceptance was submitted. The invoice stays unsold until both payments validate.",
      pending: true,
      ...watch,
    }
  } catch (error) {
    return { error: fail(error, "The acceptance could not be stored.") }
  }
}

export async function settleAcceptance(organisationId: string, roundId: string) {
  try {
    const supabase = createServiceClient()
    const round = await ownedRound(supabase, organisationId, roundId)
    const before = acceptanceSettleResult(round)
    if (!("pending" in before)) return before

    await reconcileAuctions()
    const updated = await ownedRound(supabase, organisationId, roundId)
    const after = acceptanceSettleResult(updated)
    if (!("pending" in after)) return after

    const invoice = await supabase
      .from("organisation_invoices")
      .select("buyer_organisation_id")
      .eq("id", updated.invoice_id)
      .maybeSingle()
    if (invoice.error) return { error: invoice.error.message }
    if (invoice.data?.buyer_organisation_id) return { message: "The invoice is sold." }

    const order = await supabase
      .from("sale_orders")
      .select("signed_blob")
      .eq("invoice_id", updated.invoice_id)
      .in("status", ["accepting", "submitted", "unknown"])
      .not("signed_blob", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (order.error) return { error: order.error.message }
    const blob = typeof order.data?.signed_blob === "string" ? order.data.signed_blob : ""
    const watch = blob ? watchFromBlobs([blob]) : { hashes: [] as string[], lastLedger: null }
    return {
      message: "Waiting for both payments to validate.",
      pending: true,
      ...watch,
    }
  } catch (error) {
    return { error: fail(error, "The acceptance could not be settled.") }
  }
}

function acceptanceSettleResult(round: Row): { message: string } | { error: string } | { pending: true } {
  if (round.status === "settled") return { message: "The invoice is sold." }
  if (round.status === "failed" || round.status === "expired") {
    const reason = typeof round.failure_reason === "string" ? round.failure_reason.trim() : ""
    return { error: reason || "The acceptance failed." }
  }
  if (round.status === "accepting" || round.status === "submitted") return { pending: true }
  return { error: "This auction is not waiting for acceptance settlement." }
}

function closeReady(round: Row): { error: string } | { ok: true } {
  if (round.status !== "open") return { error: "This auction is not open." }
  if (!round.deadline) return { error: "This auction has no deadline." }
  return { ok: true }
}

function ledgerTransactionType(tx: { tx_json?: unknown }) {
  if (!tx.tx_json || typeof tx.tx_json !== "object") return ""
  const type = (tx.tx_json as { TransactionType?: unknown }).TransactionType
  return typeof type === "string" ? type : ""
}

function storedTransactions(value: unknown): Row[] {
  if (!value || typeof value !== "object") return []
  const transactions = (value as { transactions?: unknown }).transactions
  if (!Array.isArray(transactions)) return []
  return transactions.filter((item): item is Row => Boolean(item) && typeof item === "object")
}

function closeLastLedger(transactions: Row[]) {
  let last: number | null = null
  for (const tx of transactions) {
    if (typeof tx.LastLedgerSequence !== "number") return null
    last = last === null ? tx.LastLedgerSequence : Math.min(last, tx.LastLedgerSequence)
  }
  return last
}

function issuanceToClose(round: Row) {
  const id = typeof round.issuance_id === "string" ? round.issuance_id.trim() : ""
  return /^[0-9A-Fa-f]{48}$/.test(id) ? id.toUpperCase() : null
}

function roundTicketSequences(round: Row) {
  const inner = asNumber(round.shared_inner_ticket)
  if (!Number.isInteger(inner) || inner <= 0) return []
  const tickets = ticketsFromInner(inner)
  return [tickets.innerTicket, tickets.preauthTicket, tickets.outerTicket]
}

async function closePlan(account: string, round: Row) {
  return withClient(async (client) => {
    const facts = await readAccount(client, account, "seller")
    const unit = await openLedgerFee(client)
    const ledger = await validatedLedger(client)
    const present = await accountTicketSequences(client, account)
    const ticketSequences = roundTicketSequences(round).filter((sequence) => present.has(sequence))
    const issuanceId = issuanceToClose(round)
    let destroyId: string | null = null
    if (issuanceId) {
      const outstanding = await issuanceOutstandingIfPresent(client, issuanceId)
      if (outstanding !== null && outstanding > 0) throw new AuctionFailure("The invoice token is still outstanding.")
      if (outstanding === 0) destroyId = issuanceId
    }
    return buildCloseTransactions({
      account,
      sequence: facts.sequence,
      unit,
      lastLedger: ledger + SUBMISSION_MARGIN_LEDGERS,
      ticketSequences,
      issuanceId: destroyId,
    })
  })
}

async function finishClose(supabase: Service, round: Row) {
  const roundId = round.id as string
  const offers = await supabase.from("invoice_offers").update({ status: "expired" }).eq("round_id", roundId).eq("status", "signed")
  if (offers.error) return { error: offers.error.message }
  const issuanceId = issuanceToClose(round)
  if (issuanceId) {
    const invoice = await supabase.from("organisation_invoices").select("mpt_issuance_id").eq("id", round.invoice_id).maybeSingle()
    if (invoice.error) return { error: invoice.error.message }
    const current = typeof invoice.data?.mpt_issuance_id === "string" ? invoice.data.mpt_issuance_id : ""
    if (current.toUpperCase() === issuanceId) {
      const cleared = await supabase
        .from("organisation_invoices")
        .update({ mpt_issuance_id: null })
        .eq("id", round.invoice_id)
        .eq("mpt_issuance_id", current)
      if (cleared.error) return { error: cleared.error.message }
    }
  }
  const ended = new Date(String(round.deadline)).getTime() <= Date.now()
  const updated = await supabase
    .from("auction_rounds")
    .update({
      status: "expired",
      failure_reason: ended ? "The seller closed the expired auction." : "The seller closed the auction.",
      updated_at: stamp(),
    })
    .eq("id", roundId)
    .eq("status", "open")
    .select("id")
  if (updated.error) return { error: updated.error.message }
  if (!updated.data?.length) return { error: "This auction is not waiting to be closed." }
  await notifyClosed(roundId, String(round.invoice_id), String(round.seller_organisation_id))
  return { message: "The auction is closed." }
}

async function clearCloseSignatures(supabase: Service, roundId: string) {
  await supabase
    .from("auction_rounds")
    .update({ close_signed: null, close_unsigned: null, updated_at: stamp() })
    .eq("id", roundId)
    .eq("status", "open")
}

export async function prepareClose(organisationId: string, identityId: string, roundId: string) {
  try {
    const supabase = createServiceClient()
    const round = await ownedRound(supabase, organisationId, roundId)
    const ready = closeReady(round)
    if ("error" in ready) return ready
    if (round.close_signed != null) return recordClose(organisationId, identityId, roundId, [])

    const stored = storedTransactions(round.close_unsigned)
    if (stored.length > 0) {
      const current = await withClient((client) => validatedLedger(client))
      const last = closeLastLedger(stored)
      if (last !== null && last > current) {
        return { roundId, transactions: stored, message: "Sign to close the auction." }
      }
    }

    const party = await organisationParty(supabase, organisationId, identityId)
    const transactions = await closePlan(party.account, round)
    if (transactions.length === 0) return finishClose(supabase, round)
    const saved = await supabase
      .from("auction_rounds")
      .update({ close_unsigned: { transactions }, close_signed: null, updated_at: stamp() })
      .eq("id", roundId)
      .eq("status", "open")
      .is("close_signed", null)
      .select("id")
    if (saved.error) return { error: saved.error.message }
    if (!saved.data?.length) return recordClose(organisationId, identityId, roundId, [])
    return { roundId, transactions, message: "Sign to close the auction." }
  } catch (error) {
    return { error: fail(error, "The auction could not be closed.") }
  }
}

export async function recordClose(
  organisationId: string,
  identityId: string | null,
  roundId: string,
  payloads: WalletSignPayload[],
) {
  try {
    const supabase = createServiceClient()
    const round = await ownedRound(supabase, organisationId, roundId)
    const ready = closeReady(round)
    if ("error" in ready) return ready

    let blobs = Array.isArray(round.close_signed) ? (round.close_signed as string[]) : []
    if (round.close_signed == null) {
      const unsigned = storedTransactions(round.close_unsigned)
      if (unsigned.length === 0) return finishClose(supabase, round)
      if (!identityId) return { error: "Sign to close the auction." }
      if (payloads.length !== unsigned.length) return { error: "Sign every close transaction." }
      const party = await organisationParty(supabase, organisationId, identityId)
      blobs = payloads.map((payload, index) => {
        const expected = unsigned[index]
        const verified = verifyWalletSignature(payload, {
          account: party.account,
          signer: party.wallet,
          unsigned: expected,
          lastLedger: Number(expected.LastLedgerSequence),
        })
        return typeof payload.tx_blob === "string" && payload.tx_blob ? payload.tx_blob : encode(verified.transaction as never)
      })
      const saved = await supabase
        .from("auction_rounds")
        .update({ close_signed: blobs, updated_at: stamp() })
        .eq("id", roundId)
        .eq("status", "open")
        .is("close_signed", null)
        .select("id")
      if (saved.error) return { error: saved.error.message }
      if (!saved.data?.length) return recordClose(organisationId, identityId, roundId, [])
    }

    if (blobs.length === 0) return finishClose(supabase, round)
    const results = await withClient(async (client) => {
      const submitted = []
      for (const blob of blobs) submitted.push(await submitIdentical(client, blob))
      return submitted
    })
    const watch = watchFromBlobs(blobs)
    if (results.some((result) => result.kind === "unknown" || result.kind === "pending")) {
      return { message: "The close is signed. Waiting for the ledger.", pending: true, roundId, ...watch }
    }
    const failed = results.find((result) => result.kind === "failed")
    if (failed && failed.kind === "failed") {
      await clearCloseSignatures(supabase, roundId)
      return { error: failed.reason }
    }
    const validatedResults = results.flatMap((result) => (result.kind === "validated" ? [result] : []))
    if (validatedResults.length !== results.length) {
      return { message: "The close is signed. Waiting for the ledger.", pending: true, roundId, ...watch }
    }
    const validated = await withClient(async (client) => {
      for (const result of validatedResults) {
        const waited = result.tx ?? (await waitForValidation(client, result.hash))
        if (!waited || transactionResult(waited) !== "tesSUCCESS") return false
      }
      return true
    })
    if (!validated) return { message: "The close is signed. Waiting for the ledger.", pending: true, roundId, ...watch }
    return finishClose(supabase, round)
  } catch (error) {
    return { error: fail(error, "The auction could not be closed.") }
  }
}

export async function reconcileAuctions() {
  const supabase = createServiceClient()
  await reconcilePendingSetups(supabase)
  const { data, error } = await supabase
    .from("sale_orders")
    .select("id, invoice_id, offer_id, buyer_organisation_id, buyer_bucket_id, offer_rlusd, face_rlusd, sold_price, status, signed_blob, tx_hash, last_ledger_sequence, mpt_issuance_id")
    .in("status", ["accepting", "submitted", "unknown"])
    .not("signed_blob", "is", null)
  if (error) throw new Error(error.message)
  for (const order of data ?? []) {
    if (typeof order.signed_blob !== "string") continue
    await reconcileOrder(supabase, order)
  }
}

async function reconcilePendingSetups(supabase: Service) {
  const { data, error } = await supabase
    .from("auction_rounds")
    .select("id, seller_organisation_id")
    .eq("status", "setup_pending")
    .not("setup_signed", "is", null)
  if (error) throw new Error(error.message)
  for (const round of data ?? []) {
    const organisationId = round.seller_organisation_id as string
    const roundId = round.id as string
    try {
      await recordSetup(organisationId, null, roundId, [])
    } catch (cause) {
      console.error("Setup reconcile failed.", roundId, cause instanceof Error ? cause.message : cause)
    }
  }
}

async function reconcileOrder(supabase: Service, order: Row) {
  const blob = String(order.signed_blob)
  const result = await withClient((client) => submitIdentical(client, blob))
  if (result.kind === "unknown" || result.kind === "pending") {
    const validated = result.kind === "pending" ? await withClient((client) => readTx(client, result.hash)) : null
    if (!validated?.validated) {
      await supabase.from("sale_orders").update({ status: "unknown", tx_hash: result.hash, updated_at: stamp() }).eq("id", order.id)
      await supabase
        .from("auction_rounds")
        .update({ status: "submitted", updated_at: stamp() })
        .eq("invoice_id", order.invoice_id)
        .in("status", ["accepting", "submitted"])
      return
    }
    if (transactionResult(validated) !== "tesSUCCESS") {
      await failBid(supabase, order, `The batch result was ${transactionResult(validated) ?? "unknown"}.`, true)
      return
    }
    await settleValidated(supabase, order, blob)
    return
  }
  if (result.kind === "failed") {
    await failBid(supabase, order, result.reason, false)
    return
  }
  await settleValidated(supabase, order, blob)
}

function batchAuthorization(value: unknown) {
  if (!value || typeof value !== "object") return null
  const row = value as Row
  const batchAccount = typeof row.batchAccount === "string" ? row.batchAccount : ""
  const signer = typeof row.signer === "string" ? row.signer : ""
  const publicKey = typeof row.publicKey === "string" ? row.publicKey : ""
  const signature = typeof row.signature === "string" ? row.signature : ""
  if (!batchAccount || !signer || !publicKey || !signature) return null
  return { batchAccount, signer, publicKey, signature }
}

async function acceptanceValidated(blob: string) {
  const payments = innerPaymentKinds(decode(blob) as Row)
  if (!payments.mpt || !payments.rlusd) {
    return { ok: false as const, confirmed: true, reason: "The acceptance is missing a payment." }
  }
  const hashes = innerHashes(blob)
  return withClient(async (client) => {
    for (const hash of hashes) {
      const inner = await readTx(client, hash)
      const result = inner ? transactionResult(inner) : null
      if (!inner?.validated || result !== "tesSUCCESS") {
        if (inner?.validated && result && result !== "tesSUCCESS") {
          return { ok: false as const, confirmed: true, reason: `An inner transaction result was ${result}.` }
        }
        return { ok: false as const, confirmed: false, reason: "An inner transaction is not in a validated ledger yet." }
      }
    }
    return { ok: true as const }
  })
}

async function settleValidated(supabase: Service, order: Row, blob: string) {
  const payments = await acceptanceValidated(blob)
  if (!payments.ok) {
    if (payments.confirmed) await failBid(supabase, order, payments.reason, true)
    else await supabase.from("sale_orders").update({ status: "submitted", updated_at: stamp() }).eq("id", order.id)
    return
  }
  const offer = await supabase.from("invoice_offers").select("*").eq("id", order.offer_id).maybeSingle()
  if (offer.error) throw new Error(offer.error.message)
  const invoice = await supabase
    .from("organisation_invoices")
    .select("face_value, currency, buyer_organisation_id")
    .eq("id", order.invoice_id)
    .maybeSingle()
  if (invoice.error) throw new Error(invoice.error.message)
  if (invoice.data?.buyer_organisation_id && invoice.data.buyer_organisation_id !== order.buyer_organisation_id) {
    await failBid(supabase, order, "The invoice was already sold.", true)
    return
  }
  const currency = String(invoice.data?.currency ?? "")
  const rate = asNumber(offer.data?.fx_rate)
  const face = asNumber(invoice.data?.face_value)
  const faceUsd = currency.trim().toUpperCase() === "BRL" ? rlusdCentsFromProceeds(cents(face), rate) / 100 : face
  const bucket = await supabase.from("organisation_buckets").select("exposure_used_usd").eq("id", order.buyer_bucket_id).maybeSingle()
  if (bucket.error) throw new Error(bucket.error.message)
  const sold = await supabase
    .from("organisation_invoices")
    .update({
      buyer_organisation_id: order.buyer_organisation_id,
      buyer_bucket_id: order.buyer_bucket_id,
      sold_price: offer.data?.brl_proceeds ?? order.sold_price,
      sold_date: today(),
      mpt_issuance_id: order.mpt_issuance_id,
    })
    .eq("id", order.invoice_id)
    .is("buyer_organisation_id", null)
    .select("id")
  if (sold.error) throw new Error(sold.error.message)
  if (sold.data?.length) {
    await supabase
      .from("organisation_buckets")
      .update({ exposure_used_usd: Math.round((asNumber(bucket.data?.exposure_used_usd) + faceUsd) * 100) / 100 })
      .eq("id", order.buyer_bucket_id)
  }
  await supabase.from("sale_orders").update({ status: "succeeded", failure_reason: null, updated_at: stamp() }).eq("id", order.id)
  const won = await supabase.from("invoice_offers").update({ status: "won" }).eq("id", order.offer_id).eq("status", "signed").select("id")
  const lost = await supabase
    .from("invoice_offers")
    .update({ status: "lost" })
    .eq("round_id", offer.data?.round_id)
    .eq("status", "signed")
    .neq("id", order.offer_id)
    .select("investor_organisation_id")
  const roundId = offer.data?.round_id as string | undefined
  if (roundId) {
    await supabase.from("auction_rounds").update({ status: "settled", updated_at: stamp() }).eq("id", roundId)
  }
  await notifySettlement({
    invoiceId: String(order.invoice_id),
    sellerOrganisationId: String(order.seller_organisation_id),
    winnerOrganisationId: won.data?.length ? String(order.buyer_organisation_id) : null,
    loserOrganisationIds: (lost.data ?? []).map((row) => String(row.investor_organisation_id)),
  })
}

async function failBid(supabase: Service, order: Row, reason: string, spentTicket: boolean) {
  await supabase.rpc("void_sale_order", { p_order_id: order.id, p_status: "failed", p_reason: reason })
  if (order.offer_id) {
    const offer = await supabase.from("invoice_offers").select("round_id").eq("id", order.offer_id).maybeSingle()
    if (spentTicket && offer.data?.round_id) {
      const failed = await supabase
        .from("invoice_offers")
        .update({ status: "failed" })
        .eq("round_id", offer.data.round_id)
        .eq("status", "signed")
        .select("id")
      await supabase
        .from("auction_rounds")
        .update({
          status: "failed",
          failure_reason: "The acceptance was included and failed, so the shared ticket was spent. Request quotes again.",
          updated_at: stamp(),
        })
        .eq("id", offer.data.round_id)
        .in("status", ["accepting", "submitted", "open"])
      if (failed.data?.length) {
        await notifyFailed(String(order.invoice_id), String(order.seller_organisation_id), String(order.buyer_organisation_id))
      }
      return
    }
    if (offer.data) {
      const round = await supabase.from("auction_rounds").select("deadline, status").eq("id", offer.data.round_id).maybeSingle()
      const ended = round.data?.deadline && new Date(String(round.data.deadline)).getTime() <= Date.now()
      await supabase
        .from("auction_rounds")
        .update({
          status: ended ? "expired" : "open",
          failure_reason: ended ? "The auction deadline passed." : null,
          updated_at: stamp(),
        })
        .eq("id", offer.data.round_id)
        .in("status", ["accepting", "submitted"])
    }
  }
}

export async function loadSellerAuction(organisationId: string, invoiceId: string) {
  const supabase = createServiceClient()
  const [invoice, roundResult, duration, lines, won] = await Promise.all([
    supabase
      .from("organisation_invoices")
      .select(
        "id, document_id, seller_organisation_id, buyer_organisation_id, obligor_organisation_id, face_value, currency, risk_score, origination_date, due_date, sold_price, sold_date, repaid, repaid_date, obligor:organisations!obligor_organisation_id(legal_name)",
      )
      .eq("id", invoiceId)
      .maybeSingle(),
    supabase
      .from("auction_rounds")
      .select(
        "id, status, deadline, failure_reason, setup_signed, close_signed, auction_invitations(id, state), invoice_offers(id, invitation_id, status, rlusd_amount, brl_proceeds, signed_at)",
      )
      .eq("invoice_id", invoiceId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    sellerDuration(supabase, organisationId).catch(() => DEFAULT_AUCTION_HOURS),
    supabase.from("organisation_invoice_lines").select("product, amount, unit").eq("invoice_id", invoiceId),
    supabase.from("invoice_offers").select("fx_rate").eq("invoice_id", invoiceId).eq("status", "won").limit(1),
  ])
  if (invoice.error) throw new Error(invoice.error.message)
  if (lines.error) throw new Error(lines.error.message)
  if (won.error) throw new Error(won.error.message)
  if (!invoice.data || invoice.data.seller_organisation_id !== organisationId) return null
  if (roundResult.error) throw new Error(roundResult.error.message)
  const round = roundResult.data
  const invitations = (round?.auction_invitations as { id: string; state: string }[] | null | undefined) ?? []
  const offers =
    (round?.invoice_offers as
      | { id: string; invitation_id: string; status: string; rlusd_amount: unknown; brl_proceeds: unknown; signed_at: unknown }[]
      | null
      | undefined) ?? []
  const eligibleCount = invitations.length
  const responded = new Set<string>()
  for (const invitation of invitations) {
    if (invitation.state === "declined" || invitation.state === "ignored") responded.add(invitation.id)
  }
  for (const offer of offers) responded.add(offer.invitation_id)
  const responseCount = responded.size
  const signed = rankBids(
    offers
      .filter((offer) => offer.status === "signed")
      .map((offer) => ({
        id: offer.id,
        rlusdCents: Math.round(asNumber(offer.rlusd_amount) * 100),
        signedAt: String(offer.signed_at),
        rlusd: asNumber(offer.rlusd_amount),
        proceeds: asNumber(offer.brl_proceeds),
      })),
  )
  const obligor = invoice.data.obligor as { legal_name?: unknown } | { legal_name?: unknown }[] | null
  const obligorRow = Array.isArray(obligor) ? obligor[0] : obligor
  const customerId = String(invoice.data.obligor_organisation_id ?? "")
  const wonRate = Number(won.data?.[0]?.fx_rate)
  return {
    invoice: {
      id: invoice.data.id as string,
      documentId: invoice.data.document_id as string,
      customer: typeof obligorRow?.legal_name === "string" ? obligorRow.legal_name : "",
      customerId,
      goods: formatGoods(
        (lines.data ?? []).map((line) => ({
          product: String(line.product ?? ""),
          unit: String(line.unit ?? ""),
          amount: asNumber(line.amount),
        })),
      ),
      face: asNumber(invoice.data.face_value),
      currency: invoice.data.currency as string,
      risk: asNumber(invoice.data.risk_score),
      issued: String(invoice.data.origination_date ?? "").slice(0, 10),
      due: String(invoice.data.due_date ?? ""),
      sold: Boolean(invoice.data.buyer_organisation_id),
      soldPrice: invoice.data.sold_price === null ? null : asNumber(invoice.data.sold_price),
      soldDate: dateOnly(invoice.data.sold_date),
      saleRate: Number.isFinite(wonRate) && wonRate > 0 ? wonRate : null,
      repaid: Boolean(invoice.data.repaid),
      repaidOn: dateOnly(invoice.data.repaid_date),
    },
    duration,
    round: round
      ? {
          id: round.id as string,
          status: round.status as string,
          deadline: (round.deadline as string | null) ?? null,
          failure: (round.failure_reason as string | null) ?? null,
          needsSignature: round.status === "setup_pending" && !round.setup_signed,
          closeSigned: round.close_signed != null,
        }
      : null,
    eligibleCount,
    responseCount,
    best: signed[0]
      ? { rlusd: signed[0].rlusd, proceeds: signed[0].proceeds, currency: String(invoice.data.currency) }
      : null,
  }
}

export async function loadInvestorInvitations(organisationId: string) {
  const supabase = createServiceClient()
  const [invitations, ignores, offers, notices] = await Promise.all([
    supabase
      .from("auction_invitations")
      .select("id, invoice_id, bucket_id, state, round_id, created_at")
      .eq("investor_organisation_id", organisationId)
      .order("created_at", { ascending: false }),
    supabase.from("auction_ignores").select("invoice_id").eq("investor_organisation_id", organisationId),
    supabase
      .from("invoice_offers")
      .select("id, invitation_id, status, rlusd_amount, signed_at")
      .eq("investor_organisation_id", organisationId),
    supabase
      .from("auction_notices")
      .select("id, body, created_at")
      .eq("organisation_id", organisationId)
      .is("read_at", null)
      .order("created_at", { ascending: false })
      .limit(20),
  ])
  if (invitations.error) throw new Error(invitations.error.message)
  if (ignores.error) throw new Error(ignores.error.message)
  if (offers.error) throw new Error(offers.error.message)
  if (notices.error) throw new Error(notices.error.message)
  const noticeIds = (notices.data ?? []).map((row) => row.id as string)
  if (noticeIds.length > 0) {
    await supabase.from("auction_notices").update({ read_at: stamp() }).in("id", noticeIds)
  }
  const hidden = new Set((ignores.data ?? []).map((row) => row.invoice_id as string))
  const visible = (invitations.data ?? []).filter((row) => row.state !== "ignored" && !hidden.has(row.invoice_id as string))
  const invoiceIds = [...new Set(visible.map((row) => row.invoice_id as string))]
  const bucketIds = [...new Set(visible.map((row) => row.bucket_id as string))]
  const roundIds = [...new Set(visible.map((row) => row.round_id as string))]
  const [invoices, buckets, rounds] = await Promise.all([
    invoiceIds.length
      ? supabase.from("organisation_invoices").select("id, document_id, face_value, currency, due_date").in("id", invoiceIds)
      : Promise.resolve({ data: [], error: null }),
    bucketIds.length
      ? supabase.from("organisation_buckets").select("id, name, apr").in("id", bucketIds)
      : Promise.resolve({ data: [], error: null }),
    roundIds.length
      ? supabase.from("auction_rounds").select("id, status, deadline").in("id", roundIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (invoices.error) throw new Error(invoices.error.message)
  if (buckets.error) throw new Error(buckets.error.message)
  if (rounds.error) throw new Error(rounds.error.message)
  const invoiceById = new Map((invoices.data ?? []).map((row) => [row.id as string, row]))
  const bucketById = new Map((buckets.data ?? []).map((row) => [row.id as string, row]))
  const roundById = new Map((rounds.data ?? []).map((row) => [row.id as string, row]))
  const offerByInvitation = new Map((offers.data ?? []).map((row) => [row.invitation_id as string, row]))
  return {
    notices: (notices.data ?? []).map((row) => ({ id: row.id as string, body: row.body as string })),
    rows: visible.map((row) => {
      const invoice = invoiceById.get(row.invoice_id as string)
      const bucket = bucketById.get(row.bucket_id as string)
      const round = roundById.get(row.round_id as string)
      const offer = offerByInvitation.get(row.id as string)
      return {
        id: row.id as string,
        invoiceId: row.invoice_id as string,
        state: row.state as string,
        bucket: String(bucket?.name ?? "Mandate"),
        apr: asNumber(bucket?.apr),
        documentId: String(invoice?.document_id ?? "Invoice"),
        face: asNumber(invoice?.face_value),
        currency: String(invoice?.currency ?? ""),
        due: String(invoice?.due_date ?? ""),
        roundStatus: String(round?.status ?? ""),
        deadline: (round?.deadline as string | null) ?? null,
        offerId: (offer?.id as string | undefined) ?? null,
        offerStatus: (offer?.status as string | undefined) ?? null,
        rlusd: offer ? asNumber(offer.rlusd_amount) : null,
      }
    }),
  }
}

export async function loadInvestorBid(organisationId: string, invitationId: string) {
  const list = await loadInvestorInvitations(organisationId)
  const row = list.rows.find((item) => item.id === invitationId)
  if (!row) return null
  const ended = row.deadline !== null && new Date(row.deadline).getTime() <= Date.now()
  if (row.roundStatus !== "open" || row.offerStatus === "signed" || ended) {
    return { row, quote: null as null | { discount: number; proceeds: number; rlusd: number; rlusdText: string; days: number } }
  }
  const days = daysUntilDue(today(), row.due.slice(0, 10))
  if (days === null || days < 0) return { row, quote: null }
  const currency = row.currency
  const rate = currency.trim().toUpperCase() === "BRL" ? await frankfurterRate() : 1
  const quote = quoteInvoice({ face: row.face, apr: row.apr, days, rate, currency })
  return { row, quote: { discount: quote.discount, proceeds: quote.proceeds, rlusd: quote.rlusd, rlusdText: quote.rlusdText, days } }
}

export async function sellerRounds(organisationId: string) {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from("auction_rounds")
    .select("invoice_id, status, deadline, created_at")
    .eq("seller_organisation_id", organisationId)
    .order("created_at", { ascending: false })
  if (error) throw new Error(error.message)
  const byInvoice = new Map<string, { status: string; deadline: string | null }>()
  for (const row of data ?? []) {
    const id = row.invoice_id as string
    if (!byInvoice.has(id)) {
      byInvoice.set(id, {
        status: row.status as string,
        deadline: (row.deadline as string | null) ?? null,
      })
    }
  }
  return byInvoice
}
