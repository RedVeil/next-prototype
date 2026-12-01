import { loadUsdRate } from "@/app/match/rate"
import { isValidClassicAddress } from "xrpl"
import { roundMoney, toRlusd } from "@/app/sandbox/settle"
import { createServiceClient } from "@/lib/supabase/service"
import { rlusdBalances } from "./balances"

type ServiceClient = ReturnType<typeof createServiceClient>

export const SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000

type WalletRow = {
  organisationId: string
  account: string
}

type SnapshotPoint = {
  capturedAt: string
  outstanding: number
}

type InvoiceHolding = {
  buyerId: string
  face: number
  repaid: number
  currency: string
}

function num(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function outstandingRlusd(holdings: InvoiceHolding[], rate: number | null, previous: number) {
  let total = 0
  for (const holding of holdings) {
    const remaining = roundMoney(Math.max(0, holding.face - holding.repaid))
    if (remaining <= 0) continue
    const code = holding.currency.trim().toUpperCase()
    if ((code === "BRL" && rate === null) || (code !== "BRL" && code !== "USD" && code !== "RLUSD")) return previous
    const converted = toRlusd(remaining, code, rate ?? 1)
    if (converted === null) return previous
    total += converted
  }
  return roundMoney(total)
}

async function reservedByOrganisation(supabase: ServiceClient, organisationIds: string[]) {
  const reserved = new Map<string, number>()
  if (organisationIds.length === 0) return reserved
  const offers = await supabase
    .from("invoice_offers")
    .select("investor_organisation_id, rlusd_amount")
    .in("investor_organisation_id", organisationIds)
    .eq("status", "signed")
  if (offers.error && !offers.error.message.includes("invoice_offers")) throw new Error(offers.error.message)
  for (const row of offers.data ?? []) {
    const id = row.investor_organisation_id as string
    reserved.set(id, (reserved.get(id) ?? 0) + num(row.rlusd_amount))
  }
  for (const id of organisationIds) reserved.set(id, roundMoney(reserved.get(id) ?? 0))
  return reserved
}

async function wallets(supabase: ServiceClient, organisationId?: string) {
  let query = supabase.from("organisations").select("id, xrpl_address")
  if (organisationId) query = query.eq("id", organisationId)
  const organisations = await query
  if (organisations.error) throw new Error(organisations.error.message)
  const listed: WalletRow[] = []
  for (const row of organisations.data ?? []) {
    const account = typeof row.xrpl_address === "string" ? row.xrpl_address : ""
    if (!isValidClassicAddress(account)) continue
    listed.push({ organisationId: row.id as string, account })
  }
  return listed
}

async function latestSnapshots(supabase: ServiceClient, organisationIds: string[]) {
  const latest = new Map<string, SnapshotPoint>()
  if (organisationIds.length === 0) return latest
  const snapshots = await supabase
    .from("organisation_portfolio_snapshots")
    .select("organisation_id, captured_at, outstanding_rlusd")
    .in("organisation_id", organisationIds)
    .order("captured_at", { ascending: false })
  if (snapshots.error) throw new Error(snapshots.error.message)
  for (const row of snapshots.data ?? []) {
    const id = row.organisation_id as string
    if (latest.has(id)) continue
    latest.set(id, { capturedAt: String(row.captured_at), outstanding: num(row.outstanding_rlusd) })
  }
  return latest
}

async function holdings(supabase: ServiceClient, organisationIds: string[]) {
  const byBuyer = new Map<string, InvoiceHolding[]>()
  if (organisationIds.length === 0) return byBuyer
  const invoices = await supabase
    .from("organisation_invoices")
    .select("buyer_organisation_id, face_value, repayment_amount, currency")
    .eq("repaid", false)
    .in("buyer_organisation_id", organisationIds)
  if (invoices.error) throw new Error(invoices.error.message)
  for (const row of invoices.data ?? []) {
    const buyerId = row.buyer_organisation_id as string | null
    if (!buyerId) continue
    const list = byBuyer.get(buyerId) ?? []
    list.push({
      buyerId,
      face: num(row.face_value),
      repaid: num(row.repayment_amount),
      currency: String(row.currency ?? ""),
    })
    byBuyer.set(buyerId, list)
  }
  return byBuyer
}

function due(walletsToRead: WalletRow[], latest: Map<string, SnapshotPoint>, now: number) {
  return walletsToRead.filter((wallet) => {
    const point = latest.get(wallet.organisationId)
    if (!point) return true
    return now - Date.parse(point.capturedAt) >= SNAPSHOT_INTERVAL_MS
  })
}

async function insertSnapshots(
  supabase: ServiceClient,
  rows: WalletRow[],
  balances: Map<string, number>,
  reservedBids: Map<string, number>,
  latest: Map<string, SnapshotPoint>,
  owned: Map<string, InvoiceHolding[]>,
  rate: number | null,
) {
  if (rows.length === 0) return 0
  const capturedAt = new Date().toISOString()
  const inserts = rows.map((wallet) => {
    const balance = balances.get(wallet.account) ?? 0
    const reserved = reservedBids.get(wallet.organisationId) ?? 0
    const available = roundMoney(Math.max(0, balance - reserved))
    const outstanding = outstandingRlusd(owned.get(wallet.organisationId) ?? [], rate, latest.get(wallet.organisationId)?.outstanding ?? 0)
    return {
      organisation_id: wallet.organisationId,
      captured_at: capturedAt,
      available_rlusd: available,
      reserved_rlusd: reserved,
      outstanding_rlusd: outstanding,
      portfolio_rlusd: roundMoney(available + reserved + outstanding),
    }
  })
  const { error } = await supabase.from("organisation_portfolio_snapshots").insert(inserts)
  if (error) throw new Error(error.message)
  return inserts.length
}

export async function captureDueSnapshots(supabase = createServiceClient()) {
  const listed = await wallets(supabase)
  const latest = await latestSnapshots(supabase, listed.map((wallet) => wallet.organisationId))
  const ready = due(listed, latest, Date.now())
  if (ready.length === 0) return 0
  const ids = ready.map((wallet) => wallet.organisationId)
  const [balances, reservedBids, rate, owned] = await Promise.all([
    rlusdBalances(ready.map((wallet) => wallet.account)),
    reservedByOrganisation(supabase, ids),
    loadUsdRate(),
    holdings(supabase, ids),
  ])
  return insertSnapshots(supabase, ready, balances, reservedBids, latest, owned, rate)
}

export async function captureOrganisationNow(supabase: ServiceClient, organisationId: string) {
  const listed = await wallets(supabase, organisationId)
  const wallet = listed[0]
  if (!wallet) throw new Error("This organisation has no wallet.")
  const latest = await latestSnapshots(supabase, [organisationId])
  const [balances, reservedBids, rate, owned] = await Promise.all([
    rlusdBalances([wallet.account]),
    reservedByOrganisation(supabase, [organisationId]),
    loadUsdRate(),
    holdings(supabase, [organisationId]),
  ])
  await insertSnapshots(supabase, [wallet], balances, reservedBids, latest, owned, rate)
}

export async function readDisplayedFunds(supabase: ServiceClient, organisationId: string) {
  const listed = await wallets(supabase, organisationId)
  const wallet = listed[0]
  if (!wallet) return null
  const latest = await latestSnapshots(supabase, [organisationId])
  const [balances, reservedBids] = await Promise.all([
    rlusdBalances([wallet.account]),
    reservedByOrganisation(supabase, [organisationId]),
  ])
  const balance = balances.get(wallet.account) ?? 0
  const reserved = reservedBids.get(organisationId) ?? 0
  const available = roundMoney(Math.max(0, balance - reserved))
  const point = latest.get(organisationId)
  if (!point || Date.now() - Date.parse(point.capturedAt) >= SNAPSHOT_INTERVAL_MS) {
    const rate = await loadUsdRate()
    const owned = await holdings(supabase, [organisationId])
    await insertSnapshots(supabase, [wallet], balances, reservedBids, latest, owned, rate)
  }
  return { available, reserved, balance }
}
