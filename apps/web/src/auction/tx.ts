import { RLUSD_CURRENCY, RLUSD_ISSUER, rlusdValue } from "../ledger/rlusd"
import { xrplSourceTag } from "../ledger/source-tag"
import {
  BatchFlags,
  GlobalFlags,
  MPTokenIssuanceCreateFlags,
  MPTokenIssuanceSetFlags,
  OfferCreateFlags,
  encode,
  hashes,
  type Batch,
  type SubmittableTransaction,
} from "xrpl"
const INNER = GlobalFlags.tfInnerBatchTxn
const RIPPLE_EPOCH_SECONDS = 946684800

export const SUBMISSION_MARGIN_LEDGERS = 50
export const LEDGER_SECONDS = 4
export const AUCTION_ISSUANCE_FLAGS =
  MPTokenIssuanceCreateFlags.tfMPTCanLock | MPTokenIssuanceCreateFlags.tfMPTCanClawback

export const AUCTION_TICKET_COUNT = 3

type JsonTx = Record<string, unknown>

export type SetupSequences = {
  trustSequence: number | null
  ticketCreateSequence: number
  ticketCount: number
  innerTicket: number
  preauthTicket: number
  outerTicket: number
  issuanceSequence: number | null
}

export function ticketsFromInner(innerTicket: number) {
  return {
    innerTicket,
    preauthTicket: innerTicket + 1,
    outerTicket: innerTicket + 2,
  }
}

export type SetupPlan = {
  needsTrust: boolean
  sequences: SetupSequences
  transactions: JsonTx[]
}

function withSigner(tx: JsonTx): JsonTx {
  return {
    ...tx,
    SigningPubKey: "",
  }
}

export function ledgerForDeadline(currentLedger: number, nowMs: number, deadlineMs: number) {
  const seconds = Math.max(0, (deadlineMs - nowMs) / 1000)
  const ledgers = Math.ceil(seconds / LEDGER_SECONDS)
  return currentLedger + ledgers + SUBMISSION_MARGIN_LEDGERS
}

export function rippleTime(ms: number) {
  return Math.floor(ms / 1000) - RIPPLE_EPOCH_SECONDS
}

export function buildSetupTransactions(input: {
  seller: string
  accountSequence: number
  needsTrust: boolean
  reuseIssuance: boolean
  unit: number
  lastLedger: number
}): SetupPlan {
  const ticketCount = AUCTION_TICKET_COUNT
  const operationCount = (input.needsTrust ? 1 : 0) + 1 + (input.reuseIssuance ? 0 : 1)
  // A batch needs at least two inners. The outer sequence is spent only in that case.
  const batched = operationCount > 1
  let sequence = input.accountSequence + (batched ? 1 : 0)
  const trustSequence = input.needsTrust ? sequence++ : null
  const ticketCreateSequence = sequence
  // TicketCreate reserves the next TicketCount sequences as tickets.
  const issuanceSequence = input.reuseIssuance ? null : ticketCreateSequence + 1 + ticketCount
  const created = ticketsFromInner(ticketCreateSequence + 1)
  const sequences: SetupSequences = {
    trustSequence,
    ticketCreateSequence,
    ticketCount,
    innerTicket: created.innerTicket,
    preauthTicket: created.preauthTicket,
    outerTicket: created.outerTicket,
    issuanceSequence,
  }
  const bodies: JsonTx[] = []
  if (sequences.trustSequence !== null) {
    bodies.push({
      TransactionType: "TrustSet",
      Account: input.seller,
      Sequence: sequences.trustSequence,
      LimitAmount: { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: "1000000000" },
    })
  }
  bodies.push({
    TransactionType: "TicketCreate",
    Account: input.seller,
    Sequence: sequences.ticketCreateSequence,
    TicketCount: sequences.ticketCount,
  })
  if (sequences.issuanceSequence !== null) {
    bodies.push({
      TransactionType: "MPTokenIssuanceCreate",
      Account: input.seller,
      Sequence: sequences.issuanceSequence,
      MaximumAmount: "1",
      Flags: AUCTION_ISSUANCE_FLAGS,
    })
  }
  if (!batched) {
    return {
      needsTrust: input.needsTrust,
      sequences,
      transactions: bodies.map((body) =>
        withSigner({
          ...body,
          Fee: String(input.unit * 2),
          LastLedgerSequence: input.lastLedger,
          SourceTag: xrplSourceTag(),
        }),
      ),
    }
  }
  const raw = bodies.map((body) => ({ RawTransaction: inner(body, Number(body.Sequence)) }))
  return {
    needsTrust: input.needsTrust,
    sequences,
    transactions: [
      withSigner({
        TransactionType: "Batch",
        Account: input.seller,
        Flags: BatchFlags.tfAllOrNothing,
        Sequence: input.accountSequence,
        Fee: String(input.unit * (2 + raw.length + 2)),
        LastLedgerSequence: input.lastLedger,
        RawTransactions: raw,
        SourceTag: xrplSourceTag(),
      }),
    ],
  }
}

export function mptAmount(issuanceId: string): JsonTx {
  return { mpt_issuance_id: issuanceId, value: "1" }
}

export function rlusdAmount(rlusd: number): JsonTx {
  return { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: rlusdValue(rlusd) }
}

function inner(tx: JsonTx, sequence?: number, ticket?: number): JsonTx {
  const flagged = {
    ...tx,
    Fee: "0",
    Flags: (Number(tx.Flags ?? 0) | INNER) >>> 0,
    SigningPubKey: "",
    SourceTag: xrplSourceTag(),
  }
  if (ticket !== undefined) return { ...flagged, Sequence: 0, TicketSequence: ticket }
  return { ...flagged, Sequence: sequence }
}

export type BuiltBid = {
  tx: JsonTx
  txIDs: string[]
  investorSequence: number
  sellerLockSequence: number
}

export function buildBidBatch(input: {
  seller: string
  investor: string
  issuanceId: string
  rlusd: number
  outerTicket: number
  innerTicket: number
  sellerSequence: number
  investorSequence: number
  sellerPreauth: boolean
  investorPreauth: boolean
  lastLedger: number
  fee: string
}): BuiltBid {
  if (input.seller === input.investor) throw new Error("The seller and the investor use the same multisig.")
  if (input.outerTicket === input.innerTicket) throw new Error("The bid ticket and the shared ticket are the same.")
  const raw: { RawTransaction: JsonTx }[] = []
  let sellerSequence = input.sellerSequence
  let investorSequence = input.investorSequence
  const pushSeller = (tx: JsonTx, ticket?: number) => {
    if (ticket !== undefined) {
      raw.push({ RawTransaction: inner({ ...tx, Account: input.seller }, undefined, ticket) })
      return
    }
    const sequence = sellerSequence
    sellerSequence += 1
    raw.push({ RawTransaction: inner({ ...tx, Account: input.seller }, sequence) })
  }
  const pushInvestor = (tx: JsonTx) => {
    const sequence = investorSequence
    investorSequence += 1
    raw.push({ RawTransaction: inner({ ...tx, Account: input.investor }, sequence) })
  }

  if (input.sellerPreauth) pushSeller({ TransactionType: "DepositPreauth", Authorize: input.investor })
  if (input.investorPreauth) pushInvestor({ TransactionType: "DepositPreauth", Authorize: input.seller })
  pushSeller(
    {
      TransactionType: "Payment",
      Destination: input.investor,
      Amount: { mpt_issuance_id: input.issuanceId, value: "1" },
    },
    input.innerTicket,
  )
  const paymentSequence = investorSequence
  pushInvestor({
    TransactionType: "Payment",
    Destination: input.seller,
    Amount: { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: rlusdValue(input.rlusd) },
  })
  const lockSequence = sellerSequence
  pushSeller({
    TransactionType: "MPTokenIssuanceSet",
    MPTokenIssuanceID: input.issuanceId,
    Holder: input.investor,
    Flags: MPTokenIssuanceSetFlags.tfMPTLock,
  })
  if (raw.length > 8) throw new Error("The bid needs more than 8 inner transactions.")

  const tx: JsonTx = {
    TransactionType: "Batch",
    Account: input.seller,
    Flags: BatchFlags.tfAllOrNothing,
    Sequence: 0,
    TicketSequence: input.outerTicket,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    RawTransactions: raw,
    SourceTag: xrplSourceTag(),
  }
  return {
    tx,
    txIDs: raw.map((item) => hashes.hashSignedTx(encode(item.RawTransaction as never))),
    investorSequence: paymentSequence,
    sellerLockSequence: lockSequence,
  }
}

export function buildTransferBatch(input: {
  seller: string
  investor: string
  issuanceId: string
  rlusd: number
  outerTicket: number
  innerTicket: number
  preauthTicket: number
  sellerSequence: number
  investorSequence: number
  sellerPreauth: boolean
  investorPreauth: boolean
  authorize: boolean
  lastLedger: number
  fee: string
}): BuiltBid {
  if (input.seller === input.investor) throw new Error("The seller and the investor use the same multisig.")
  if (input.outerTicket === input.innerTicket) throw new Error("The bid ticket and the shared ticket are the same.")
  const raw: { RawTransaction: JsonTx }[] = []
  let sellerSequence = input.sellerSequence
  let investorSequence = input.investorSequence
  const pushSeller = (tx: JsonTx, ticket?: number) => {
    if (ticket !== undefined) {
      raw.push({ RawTransaction: inner({ ...tx, Account: input.seller }, undefined, ticket) })
      return
    }
    const sequence = sellerSequence
    sellerSequence += 1
    raw.push({ RawTransaction: inner({ ...tx, Account: input.seller }, sequence) })
  }
  const pushInvestor = (tx: JsonTx) => {
    const sequence = investorSequence
    investorSequence += 1
    raw.push({ RawTransaction: inner({ ...tx, Account: input.investor }, sequence) })
  }
  if (input.sellerPreauth) {
    pushSeller({ TransactionType: "DepositPreauth", Authorize: input.investor }, input.preauthTicket)
  }
  if (input.investorPreauth) pushInvestor({ TransactionType: "DepositPreauth", Authorize: input.seller })
  if (input.authorize) pushInvestor({ TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: input.issuanceId })
  pushSeller(
    {
      TransactionType: "Payment",
      Destination: input.investor,
      Amount: mptAmount(input.issuanceId),
    },
    input.innerTicket,
  )
  const paymentSequence = investorSequence
  pushInvestor({
    TransactionType: "Payment",
    Destination: input.seller,
    Amount: rlusdAmount(input.rlusd),
  })
  if (raw.length > 8) throw new Error("The bid needs more than 8 inner transactions.")
  const tx: JsonTx = {
    TransactionType: "Batch",
    Account: input.seller,
    Flags: BatchFlags.tfAllOrNothing,
    Sequence: 0,
    TicketSequence: input.outerTicket,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    RawTransactions: raw,
    SourceTag: xrplSourceTag(),
  }
  return {
    tx,
    txIDs: raw.map((item) => hashes.hashSignedTx(encode(item.RawTransaction as never))),
    investorSequence: paymentSequence,
    sellerLockSequence: sellerSequence,
  }
}

// Kept for when MPTokensV2 is enabled. This server rejects an MPT OfferCreate with temDISABLED until then.
export function buildBidOffer(input: {
  investor: string
  issuanceId: string
  rlusd: number
  expiration: number
  sequence: number
  fee: string
  lastLedger: number
}): JsonTx {
  return withSigner({
    TransactionType: "OfferCreate",
    Account: input.investor,
    TakerPays: mptAmount(input.issuanceId),
    TakerGets: rlusdAmount(input.rlusd),
    Expiration: input.expiration,
    Sequence: input.sequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildOfferCancel(input: {
  account: string
  offerSequence: number
  sequence: number
  fee: string
  lastLedger: number
}): JsonTx {
  return withSigner({
    TransactionType: "OfferCancel",
    Account: input.account,
    OfferSequence: input.offerSequence,
    Sequence: input.sequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildInvestorPreauth(input: {
  investor: string
  seller: string
  sequence: number
  fee: string
  lastLedger: number
}): JsonTx {
  return withSigner({
    TransactionType: "DepositPreauth",
    Account: input.investor,
    Authorize: input.seller,
    Sequence: input.sequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildAcceptBatch(input: {
  seller: string
  investor: string
  issuanceId: string
  rlusd: number
  sellerSequence: number
  sellerPreauth: boolean
  lastLedger: number
  fee: string
}): JsonTx {
  if (input.seller === input.investor) throw new Error("The seller and the investor use the same multisig.")
  const raw: { RawTransaction: JsonTx }[] = []
  let sequence = input.sellerSequence + 1
  const push = (tx: JsonTx) => {
    raw.push({ RawTransaction: inner({ ...tx, Account: input.seller }, sequence) })
    sequence += 1
  }
  if (input.sellerPreauth) push({ TransactionType: "DepositPreauth", Authorize: input.investor })
  push({
    TransactionType: "OfferCreate",
    TakerGets: mptAmount(input.issuanceId),
    TakerPays: rlusdAmount(input.rlusd),
    Flags: OfferCreateFlags.tfFillOrKill,
  })
  push({
    TransactionType: "MPTokenIssuanceSet",
    MPTokenIssuanceID: input.issuanceId,
    Holder: input.investor,
    Flags: MPTokenIssuanceSetFlags.tfMPTLock,
  })
  return {
    TransactionType: "Batch",
    Account: input.seller,
    Flags: BatchFlags.tfAllOrNothing,
    Sequence: input.sellerSequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    RawTransactions: raw,
    SourceTag: xrplSourceTag(),
  }
}

export function acceptBatchShape(tx: JsonTx) {
  const raw = tx.RawTransactions
  if (!Array.isArray(raw)) return { offer: false, lock: false }
  let offer = false
  let lock = false
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const innerTx = (item as { RawTransaction?: JsonTx }).RawTransaction
    if (!innerTx) continue
    if (innerTx.TransactionType === "OfferCreate") {
      const gets = innerTx.TakerGets
      const pays = innerTx.TakerPays
      if (gets && typeof gets === "object" && "mpt_issuance_id" in gets && pays && typeof pays === "object" && "currency" in pays) {
        offer = true
      }
    }
    if (
      innerTx.TransactionType === "MPTokenIssuanceSet" &&
      (Number(innerTx.Flags ?? 0) & MPTokenIssuanceSetFlags.tfMPTLock) !== 0
    ) {
      lock = true
    }
  }
  return { offer, lock }
}

export function buildHolderAuthorize(input: {
  investor: string
  issuanceId: string
  sequence: number
  fee: string
  lastLedger: number
}): JsonTx {
  return withSigner({
    TransactionType: "MPTokenAuthorize",
    Account: input.investor,
    MPTokenIssuanceID: input.issuanceId,
    Sequence: input.sequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildSequenceCancel(input: {
  account: string
  sequence: number
  fee: string
  lastLedger: number
}): JsonTx {
  return withSigner({
    TransactionType: "AccountSet",
    Account: input.account,
    Sequence: input.sequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildTicketCancel(input: {
  account: string
  ticketSequence: number
  fee: string
  lastLedger: number
}): JsonTx {
  // This XRPL stack has no TicketCancel type. A no-op AccountSet spends the ticket.
  return withSigner({
    TransactionType: "AccountSet",
    Account: input.account,
    Sequence: 0,
    TicketSequence: input.ticketSequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildIssuanceDestroy(input: {
  account: string
  sequence: number
  issuanceId: string
  fee: string
  lastLedger: number
}): JsonTx {
  return withSigner({
    TransactionType: "MPTokenIssuanceDestroy",
    Account: input.account,
    MPTokenIssuanceID: input.issuanceId,
    Sequence: input.sequence,
    Fee: input.fee,
    LastLedgerSequence: input.lastLedger,
    SourceTag: xrplSourceTag(),
  })
}

export function buildCloseTransactions(input: {
  account: string
  sequence: number
  unit: number
  lastLedger: number
  ticketSequences: number[]
  issuanceId: string | null
}): JsonTx[] {
  const count = input.ticketSequences.length + (input.issuanceId ? 1 : 0)
  if (count === 0) return []
  if (count === 1) {
    const fee = String(input.unit * 2)
    if (input.issuanceId) {
      return [
        buildIssuanceDestroy({
          account: input.account,
          sequence: input.sequence,
          issuanceId: input.issuanceId,
          fee,
          lastLedger: input.lastLedger,
        }),
      ]
    }
    return [
      buildTicketCancel({
        account: input.account,
        ticketSequence: input.ticketSequences[0],
        fee,
        lastLedger: input.lastLedger,
      }),
    ]
  }

  const raw: { RawTransaction: JsonTx }[] = []
  for (const ticketSequence of input.ticketSequences) {
    raw.push({
      RawTransaction: inner({ TransactionType: "AccountSet", Account: input.account }, undefined, ticketSequence),
    })
  }
  if (input.issuanceId) {
    raw.push({
      RawTransaction: inner(
        { TransactionType: "MPTokenIssuanceDestroy", Account: input.account, MPTokenIssuanceID: input.issuanceId },
        input.sequence + 1,
      ),
    })
  }
  return [
    withSigner({
      TransactionType: "Batch",
      Account: input.account,
      Flags: BatchFlags.tfAllOrNothing,
      Sequence: input.sequence,
      Fee: String(input.unit * (2 + raw.length + 2)),
      LastLedgerSequence: input.lastLedger,
      RawTransactions: raw,
      SourceTag: xrplSourceTag(),
    }),
  ]
}

export function attachBatchSigner(tx: JsonTx, authorization: {
  batchAccount: string
  signer: string
  publicKey: string
  signature: string
}) {
  if (authorization.signer !== authorization.batchAccount) {
    throw new Error("The bid signer is not the investor account.")
  }
  return {
    ...tx,
    BatchSigners: [
      {
        BatchSigner: {
          Account: authorization.batchAccount,
          SigningPubKey: authorization.publicKey,
          TxnSignature: authorization.signature,
        },
      },
    ],
  }
}

export function forSellerSignature(tx: JsonTx) {
  return withSigner(tx)
}

export function innerPaymentKinds(tx: JsonTx) {
  const raw = tx.RawTransactions
  if (!Array.isArray(raw)) return { mpt: false, rlusd: false }
  let mpt = false
  let rlusd = false
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const innerTx = (item as { RawTransaction?: JsonTx }).RawTransaction
    if (!innerTx || innerTx.TransactionType !== "Payment") continue
    const amount = innerTx.Amount
    if (!amount || typeof amount !== "object") continue
    if ("mpt_issuance_id" in amount) mpt = true
    if ("currency" in amount) rlusd = true
  }
  return { mpt, rlusd }
}

export type { Batch, SubmittableTransaction }
