"use server"

import { loadUsdRate } from "@/app/match/rate"
import { loadInvestorInvitations, sellerRounds } from "@/auction/domain"
import { createServiceClient } from "@/lib/supabase/service"
import { loadBoughtInvoices, loadInvestorBuckets, loadInvestorHistory, loadInvestorStats } from "../portal/investor-data"
import { loadCompanyProfile, loadMarket } from "../portal/market-data"
import { parseMarketQuery, type MarketQuery } from "../portal/market-query"
import { formatGoods } from "../portal/format"
import type { SellerInvoiceRow } from "../portal/seller-invoices"
import { requireAdmin, requireUser } from "../portal/guard"
import { auctionPastDeadline } from "../portal/seller-query"
import { walletSessionByAddress } from "../portal/session"

const OPEN_ROUND = new Set(["setup_pending", "open", "accepting", "submitted"])

async function currentSession(address?: string) {
  if (address) {
    const admin = await requireAdmin()
    if ("ok" in admin) {
      const session = await walletSessionByAddress(address)
      if (!session?.organisationId) throw new Error("That account could not be found.")
      return session
    }
  }
  const user = await requireUser()
  if ("error" in user) throw new Error(user.error)
  if (!address || address === user.session.address) return user.session
  throw new Error("Enter the admin password.")
}

function num(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function optionalNum(value: unknown) {
  if (value === null || value === undefined || value === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

async function loadInvoiceGoods(supabase: ReturnType<typeof createServiceClient>, invoiceIds: string[]) {
  const goods = new Map<string, string>()
  if (invoiceIds.length === 0) return goods
  const lineResult = await supabase
    .from("organisation_invoice_lines")
    .select("invoice_id, product, amount, unit")
    .in("invoice_id", invoiceIds)
  if (lineResult.error) throw new Error(lineResult.error.message)
  const grouped = new Map<string, { product: string; unit: string; amount: number }[]>()
  for (const row of lineResult.data ?? []) {
    const invoiceId = row.invoice_id as string
    const list = grouped.get(invoiceId) ?? []
    list.push({ product: String(row.product ?? ""), unit: String(row.unit ?? ""), amount: num(row.amount) })
    grouped.set(invoiceId, list)
  }
  for (const [invoiceId, lines] of grouped) goods.set(invoiceId, formatGoods(lines))
  return goods
}

export async function loadAuctionsPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  const id = session.organisationId
  const seller = session.roles.includes("seller")
  const investor = session.roles.includes("investor")
  const rows: { kind: "seller" | "investor"; id: string; title: string; detail: string; status: string }[] = []

  if (seller) {
    const rounds = await sellerRounds(id)
    const open = [...rounds.entries()].filter(([, round]) => OPEN_ROUND.has(round.status))
    if (open.length > 0) {
      const supabase = createServiceClient()
      const invoices = await supabase
        .from("organisation_invoices")
        .select("id, document_id")
        .in(
          "id",
          open.map(([invoiceId]) => invoiceId),
        )
      if (invoices.error) throw new Error(invoices.error.message)
      const titles = new Map((invoices.data ?? []).map((row) => [row.id as string, String(row.document_id ?? "Invoice")]))
      for (const [invoiceId, round] of open) {
        rows.push({
          kind: "seller",
          id: invoiceId,
          title: titles.get(invoiceId) ?? "Invoice",
          detail: "Your auction",
          status: auctionPastDeadline(round.status, round.deadline) ? "expired" : round.status,
        })
      }
    }
  }

  if (investor) {
    const invitations = await loadInvestorInvitations(id)
    for (const row of invitations.rows) {
      if (!OPEN_ROUND.has(row.roundStatus)) continue
      if (auctionPastDeadline(row.roundStatus, row.deadline)) continue
      rows.push({
        kind: "investor",
        id: row.id,
        title: row.documentId,
        detail: row.bucket,
        status: row.roundStatus,
      })
    }
  }

  return { rows }
}

export async function loadMandatesPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  if (!session.roles.includes("investor")) throw new Error("Sign in as an investor.")
  return loadInvestorBuckets(session.organisationId)
}

export async function loadInvoicesPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  if (!session.roles.includes("seller")) throw new Error("Sign in as a seller.")
  const id = session.organisationId
  const supabase = createServiceClient()
  const [invoicesResult, organisationsResult, hoursResult, usdRate, rounds] = await Promise.all([
    supabase
      .from("organisation_invoices")
      .select(
        "id, document_id, obligor_organisation_id, buyer_organisation_id, face_value, currency, risk_score, origination_date, due_date, sold_price, repaid, repaid_date",
      )
      .eq("seller_organisation_id", id),
    supabase.from("organisations").select("id, legal_name").order("legal_name"),
    supabase.from("organisations").select("auction_duration_hours").eq("id", id).maybeSingle(),
    loadUsdRate(),
    sellerRounds(id),
  ])
  if (invoicesResult.error) throw new Error(invoicesResult.error.message)
  if (organisationsResult.error) throw new Error(organisationsResult.error.message)
  if (hoursResult.error) throw new Error(hoursResult.error.message)
  const names = new Map((organisationsResult.data ?? []).map((row) => [row.id as string, String(row.legal_name ?? "")]))
  const goods = await loadInvoiceGoods(
    supabase,
    (invoicesResult.data ?? []).map((row) => row.id as string),
  )
  const invoices: SellerInvoiceRow[] = (invoicesResult.data ?? []).map((row) => {
    const invoiceId = row.id as string
    const unsold = !row.buyer_organisation_id
    const round = unsold && !row.repaid ? rounds.get(invoiceId) : null
    return {
      id: invoiceId,
      documentId: String(row.document_id ?? ""),
      obligor: names.get(row.obligor_organisation_id as string) ?? "",
      goods: goods.get(invoiceId) ?? "",
      faceValue: num(row.face_value),
      currency: String(row.currency ?? ""),
      riskScore: num(row.risk_score),
      issued: String(row.origination_date ?? "").slice(0, 10),
      dueDate: String(row.due_date ?? "").slice(0, 10),
      soldPrice: optionalNum(row.sold_price),
      repaid: Boolean(row.repaid),
      repaidOn: row.repaid_date ? String(row.repaid_date).slice(0, 10) : null,
      unsold,
      offer: null,
      auctionStatus: round?.status ?? null,
      auctionDeadline: round?.deadline ?? null,
    }
  })
  return {
    invoices,
    usdRate,
    organisations: (organisationsResult.data ?? []).map((row) => ({
      id: row.id as string,
      legalName: String(row.legal_name ?? ""),
    })),
    auctionHours: num(hoursResult.data?.auction_duration_hours) || 24,
  }
}

export async function loadHistoryPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  const [items, usdRate] = await Promise.all([loadInvestorHistory(session.organisationId), loadUsdRate()])
  return { items, usdRate }
}

export async function loadPortfolioPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  if (!session.roles.includes("investor")) throw new Error("Sign in as an investor.")
  const [bought, usdRate] = await Promise.all([loadBoughtInvoices(session.organisationId), loadUsdRate()])
  return {
    outstanding: bought.filter((row) => row.status !== "repaid"),
    repaid: bought.filter((row) => row.status === "repaid"),
    usdRate,
  }
}

export async function loadMarketPanel(query: MarketQuery = parseMarketQuery({}), address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  if (!session.roles.includes("investor")) throw new Error("Sign in as an investor.")
  const data = await loadMarket(query)
  return { data, query }
}

export async function loadCompanyPanel(companyId: string, address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  if (!session.roles.includes("investor")) throw new Error("Sign in as an investor.")
  const profile = await loadCompanyProfile(companyId)
  if (!profile) throw new Error("That company could not be found.")
  return profile
}

export async function loadStatsPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  const [stats, usdRate] = await Promise.all([loadInvestorStats(session.organisationId), loadUsdRate()])
  return { stats, usdRate }
}
