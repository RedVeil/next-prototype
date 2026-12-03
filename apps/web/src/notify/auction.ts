import { rlusdValue } from "../ledger/rlusd"
import { createServiceClient } from "../lib/supabase/service"
import {
  closedMessage,
  declinedMessage,
  failedMessage,
  inviteMessage,
  lostMessage,
  notifyOrganisations,
  offerMessage,
  soldSellerMessage,
  soldWinnerMessage,
  withdrawnMessage,
} from "./telegram"

type Service = ReturnType<typeof createServiceClient>

function report(error: unknown) {
  console.error("Telegram notice failed.", error instanceof Error ? error.message : error)
}

async function documentLabel(supabase: Service, invoiceId: string) {
  const { data, error } = await supabase.from("organisation_invoices").select("document_id").eq("id", invoiceId).maybeSingle()
  if (error) throw new Error(error.message)
  const label = typeof data?.document_id === "string" ? data.document_id.trim() : ""
  return label || "Invoice"
}

async function organisationLabel(supabase: Service, organisationId: string) {
  const { data, error } = await supabase.from("organisations").select("legal_name").eq("id", organisationId).maybeSingle()
  if (error) throw new Error(error.message)
  const label = typeof data?.legal_name === "string" ? data.legal_name.trim() : ""
  return label || "An investor"
}

export async function notifyInvites(documentId: string, invites: { organisationId: string; mandate: string }[]) {
  try {
    await Promise.all(
      invites.map((invite) => notifyOrganisations([invite.organisationId], inviteMessage(documentId, invite.mandate))),
    )
  } catch (error) {
    report(error)
  }
}

export async function notifyOffer(roundId: string, rlusd: number) {
  try {
    const supabase = createServiceClient()
    const round = await supabase.from("auction_rounds").select("seller_organisation_id, invoice_id").eq("id", roundId).maybeSingle()
    if (round.error) throw new Error(round.error.message)
    if (!round.data?.seller_organisation_id || !round.data.invoice_id) return
    const document = await documentLabel(supabase, String(round.data.invoice_id))
    const amount = Number.isFinite(rlusd) ? rlusdValue(rlusd) : "0"
    await notifyOrganisations([String(round.data.seller_organisation_id)], offerMessage(document, amount))
  } catch (error) {
    report(error)
  }
}

export async function notifyDeclined(roundId: string, invoiceId: string, investorOrganisationId: string) {
  try {
    const supabase = createServiceClient()
    const round = await supabase.from("auction_rounds").select("seller_organisation_id").eq("id", roundId).maybeSingle()
    if (round.error) throw new Error(round.error.message)
    if (!round.data?.seller_organisation_id) return
    const document = await documentLabel(supabase, invoiceId)
    const investor = await organisationLabel(supabase, investorOrganisationId)
    await notifyOrganisations([String(round.data.seller_organisation_id)], declinedMessage(document, investor))
  } catch (error) {
    report(error)
  }
}

export async function notifyWithdrawn(roundId: string, invoiceId: string) {
  try {
    const supabase = createServiceClient()
    const round = await supabase.from("auction_rounds").select("seller_organisation_id").eq("id", roundId).maybeSingle()
    if (round.error) throw new Error(round.error.message)
    if (!round.data?.seller_organisation_id) return
    const document = await documentLabel(supabase, invoiceId)
    await notifyOrganisations([String(round.data.seller_organisation_id)], withdrawnMessage(document))
  } catch (error) {
    report(error)
  }
}

export async function notifySettlement(input: {
  invoiceId: string
  sellerOrganisationId: string
  winnerOrganisationId: string | null
  loserOrganisationIds: string[]
}) {
  try {
    const supabase = createServiceClient()
    const document = await documentLabel(supabase, input.invoiceId)
    if (input.winnerOrganisationId) {
      await notifyOrganisations([input.sellerOrganisationId], soldSellerMessage(document))
      await notifyOrganisations([input.winnerOrganisationId], soldWinnerMessage(document))
    }
    const losers = [...new Set(input.loserOrganisationIds.filter((id) => id.length > 0))]
    await Promise.all(losers.map((id) => notifyOrganisations([id], lostMessage(document))))
  } catch (error) {
    report(error)
  }
}

export async function notifyFailed(invoiceId: string, sellerOrganisationId: string, bidderOrganisationId: string) {
  try {
    const supabase = createServiceClient()
    const document = await documentLabel(supabase, invoiceId)
    const text = failedMessage(document)
    await notifyOrganisations([sellerOrganisationId], text)
    if (bidderOrganisationId && bidderOrganisationId !== sellerOrganisationId) {
      await notifyOrganisations([bidderOrganisationId], text)
    }
  } catch (error) {
    report(error)
  }
}

export async function notifyClosed(roundId: string, invoiceId: string, sellerOrganisationId: string) {
  try {
    const supabase = createServiceClient()
    const invited = await supabase.from("auction_invitations").select("investor_organisation_id").eq("round_id", roundId)
    if (invited.error) throw new Error(invited.error.message)
    const document = await documentLabel(supabase, invoiceId)
    const investors = (invited.data ?? []).map((row) => String(row.investor_organisation_id))
    await notifyOrganisations([sellerOrganisationId, ...investors], closedMessage(document))
  } catch (error) {
    report(error)
  }
}
