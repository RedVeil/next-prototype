import { daysUntilDue } from "@/app/match/match"
import { loadUsdRate } from "@/app/match/rate"
import { reservedXrp } from "@/app/sandbox/ledger"
import { roundMoney, toRlusd } from "@/app/sandbox/settle"
import { selectAll } from "@/lib/supabase/batch"
import { createServiceClient } from "@/lib/supabase/service"
import { readDisplayedFunds } from "@/portfolio/capture"
import { isValidClassicAddress } from "xrpl"

const openRound = ["setup_pending", "open", "accepting", "submitted"]

// Same cutoff as the Past Invoices table: a due date before today stays out of the balance.
export function invoiceIsPast(due: string, today: string) {
  const remaining = daysUntilDue(today, due)
  return remaining !== null && remaining < 0
}

function invoiceIsCurrent(due: string, today: string) {
  const remaining = daysUntilDue(today, due)
  return remaining !== null && remaining >= 0
}

export type PortfolioParts = {
  availableCash: number
  reservedCash: number
  boughtInvoices: number
  reservedInvoices: number
  availableInvoices: number
  omittedInvoices: number
}

export type MultisigXrp =
  | { kind: "none" }
  | { kind: "unknown" }
  | { kind: "unfunded" }
  | { kind: "known"; free: string; reserved: string }

type FaceRow = {
  id: string
  face: number
  currency: string
  due: string
  buyerId: string
}

function num(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function faceRlusd(face: number, currency: string, rate: number | null) {
  const code = currency.trim().toUpperCase()
  if (code === "RLUSD" || code === "USD") return roundMoney(face)
  if (code === "BRL" && rate !== null) return toRlusd(face, code, rate)
  return null
}

async function committedRlusd(supabase: ReturnType<typeof createServiceClient>, organisationId: string) {
  const offers = await supabase
    .from("invoice_offers")
    .select("rlusd_amount")
    .eq("investor_organisation_id", organisationId)
    .eq("status", "signed")
  if (offers.error && !offers.error.message.includes("invoice_offers")) throw new Error(offers.error.message)
  return roundMoney((offers.data ?? []).reduce((sum, row) => sum + num(row.rlusd_amount), 0))
}

export async function loadMultisigXrp(organisationId: string): Promise<MultisigXrp> {
  if (!organisationId) return { kind: "none" }
  try {
    const supabase = createServiceClient()
    const organisation = await supabase
      .from("organisations")
      .select("xrpl_address")
      .eq("id", organisationId)
      .maybeSingle()
    if (organisation.error) return { kind: "unknown" }
    const address = typeof organisation.data?.xrpl_address === "string" ? organisation.data.xrpl_address : ""
    const found = isValidClassicAddress(address) ? address : ""
    if (!found) return { kind: "none" }
    const reserves = await reservedXrp([found])
    const reserve = reserves.get(found)
    if (!reserve) return { kind: "unfunded" }
    return { kind: "known", free: reserve.free, reserved: reserve.reserved }
  } catch {
    return { kind: "unknown" }
  }
}

export async function loadPortfolio(organisationId: string): Promise<PortfolioParts> {
  const empty: PortfolioParts = {
    availableCash: 0,
    reservedCash: 0,
    boughtInvoices: 0,
    reservedInvoices: 0,
    availableInvoices: 0,
    omittedInvoices: 0,
  }
  if (!organisationId) return empty

  const supabase = createServiceClient()
  const today = new Date().toISOString().slice(0, 10)
  const [funds, committed, rate, bought, seller, rounds] = await Promise.all([
    readDisplayedFunds(supabase, organisationId),
    committedRlusd(supabase, organisationId),
    loadUsdRate(),
    selectAll((from, to) =>
      supabase
        .from("organisation_invoices")
        .select("id, face_value, currency, due_date")
        .eq("buyer_organisation_id", organisationId)
        .eq("repaid", false)
        .order("id")
        .range(from, to),
    ),
    selectAll((from, to) =>
      supabase
        .from("organisation_invoices")
        .select("id, face_value, currency, due_date, buyer_organisation_id")
        .eq("seller_organisation_id", organisationId)
        .order("id")
        .range(from, to),
    ),
    selectAll((from, to) =>
      supabase
        .from("auction_rounds")
        .select("invoice_id")
        .eq("seller_organisation_id", organisationId)
        .in("status", openRound)
        .order("id")
        .range(from, to),
    ),
  ])

  const openInvoices = new Set(rounds.map((row) => row.invoice_id as string))
  const boughtIds = new Set<string>()
  let omittedInvoices = 0
  let boughtInvoices = 0
  for (const row of bought) {
    const id = row.id as string
    boughtIds.add(id)
    if (invoiceIsPast(String(row.due_date ?? "").slice(0, 10), today)) continue
    const converted = faceRlusd(num(row.face_value), String(row.currency ?? ""), rate)
    if (converted === null) {
      omittedInvoices += 1
      continue
    }
    boughtInvoices += converted
  }

  let reservedInvoices = 0
  let availableInvoices = 0
  for (const row of seller) {
    const invoice: FaceRow = {
      id: row.id as string,
      face: num(row.face_value),
      currency: String(row.currency ?? ""),
      due: String(row.due_date ?? "").slice(0, 10),
      buyerId: typeof row.buyer_organisation_id === "string" ? row.buyer_organisation_id : "",
    }
    if (boughtIds.has(invoice.id)) continue
    if (invoiceIsPast(invoice.due, today)) continue
    const inAuction = openInvoices.has(invoice.id)
    const available = !invoice.buyerId && invoiceIsCurrent(invoice.due, today)
    if (!inAuction && !available) continue
    const converted = faceRlusd(invoice.face, invoice.currency, rate)
    if (converted === null) {
      omittedInvoices += 1
      continue
    }
    if (inAuction) reservedInvoices += converted
    else availableInvoices += converted
  }

  const balance = funds?.balance ?? 0
  return {
    availableCash: roundMoney(Math.max(0, balance - committed)),
    reservedCash: roundMoney(committed),
    boughtInvoices: roundMoney(boughtInvoices),
    reservedInvoices: roundMoney(reservedInvoices),
    availableInvoices: roundMoney(availableInvoices),
    omittedInvoices,
  }
}

async function organisationHasRole(organisationId: string, role: "seller" | "investor") {
  if (!organisationId) return false
  const supabase = createServiceClient()
  const roles = await supabase
    .from("organisation_members")
    .select("id, membership_roles!inner(role)")
    .eq("organisation_id", organisationId)
    .eq("membership_roles.role", role)
    .limit(1)
  if (roles.error) throw new Error(roles.error.message)
  return (roles.data ?? []).length > 0
}

export function organisationSells(organisationId: string) {
  return organisationHasRole(organisationId, "seller")
}

export function organisationInvests(organisationId: string) {
  return organisationHasRole(organisationId, "investor")
}

export async function loadObligors() {
  const supabase = createServiceClient()
  const organisations = await supabase.from("organisations").select("id, legal_name").order("legal_name")
  if (organisations.error) throw new Error(organisations.error.message)
  return (organisations.data ?? []).map((row) => ({
    id: row.id as string,
    legalName: typeof row.legal_name === "string" ? row.legal_name : "",
  }))
}
