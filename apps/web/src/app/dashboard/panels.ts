"use server"

import { daysUntilDue } from "@/app/match/match"
import { frankfurterRate, loadUsdRate } from "@/app/match/rate"
import { loadInvestorInvitations, loadSellerAuction, sellerRounds } from "@/auction/domain"
import { chosenBid } from "@/auction/price"
import { createServiceClient } from "@/lib/supabase/service"
import { loadCompanyBooks } from "../portal/company-stats-data"
import { loadBoughtInvoices, loadInvestorBuckets, loadInvestorHistory, loadInvestorStats, wonSaleRates } from "../portal/investor-data"
import { loadMarket } from "../portal/market-data"
import { parseMarketQuery, type MarketQuery } from "../portal/market-query"
import { formatGoods } from "../portal/format"
import type { SellerInvoiceRow } from "../portal/seller-invoices"
import { requireAdmin, requireUser } from "../portal/guard"
import { auctionPastDeadline } from "../portal/seller-query"
import { walletSessionByAddress } from "../portal/session"

const OPEN_ROUND = new Set(["setup_pending", "open", "accepting", "submitted"])

export type AuctionInvoiceFacts = {
  documentId: string
  customer: string
  customerId: string
  goods: string
  issued: string
  dueDate: string
  faceValue: number
  currency: string
  price: number | null
  tenorFrom: string | null
  saleRate: number | null
  repaid: boolean
  repaidOn: string | null
}

export type AuctionCard =
  | {
      kind: "seller"
      id: string
      roundId: string
      title: string
      faceValue: number
      currency: string
      deadline: string | null
      phase: "pending" | "active" | "ended" | "settling"
      needsSignature: boolean
      pendingLedger: boolean
      closeSigned: boolean
      invited: number
      responses: number
      bestRlusd: number | null
      bestProceeds: number | null
      invoice: AuctionInvoiceFacts
    }
  | {
      kind: "investor"
      id: string
      title: string
      faceValue: number
      currency: string
      deadline: string | null
      roundStatus: string
      bidState: "bid" | "none" | "declined"
      offerId: string | null
      bidRlusd: number | null
      defaultRlusd: number | null
      invoice: AuctionInvoiceFacts
    }

function sellerPhase(status: string, deadline: string | null): "pending" | "active" | "ended" | "settling" {
  if (status === "setup_pending") return "pending"
  if (status === "accepting" || status === "submitted") return "settling"
  if (auctionPastDeadline(status, deadline)) return "ended"
  return "active"
}

function dateOnly(value: unknown) {
  const date = String(value ?? "").slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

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

async function loadAuctionInvoices(invoiceIds: string[]) {
  const facts = new Map<string, AuctionInvoiceFacts>()
  if (invoiceIds.length === 0) return facts
  const supabase = createServiceClient()
  const invoices = await supabase
    .from("organisation_invoices")
    .select(
      "id, document_id, obligor_organisation_id, face_value, currency, origination_date, due_date, sold_price, sold_date, repaid, repaid_date",
    )
    .in("id", invoiceIds)
  if (invoices.error) throw new Error(invoices.error.message)
  const obligorIds = [...new Set((invoices.data ?? []).map((row) => String(row.obligor_organisation_id ?? "")).filter(Boolean))]
  const [goods, rates, names] = await Promise.all([
    loadInvoiceGoods(supabase, invoiceIds),
    wonSaleRates(invoiceIds),
    obligorIds.length
      ? supabase.from("organisations").select("id, legal_name").in("id", obligorIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (names.error) throw new Error(names.error.message)
  const obligors = new Map((names.data ?? []).map((row) => [row.id as string, String(row.legal_name ?? "")]))
  for (const row of invoices.data ?? []) {
    const invoiceId = row.id as string
    const soldPrice = optionalNum(row.sold_price)
    facts.set(invoiceId, {
      documentId: String(row.document_id ?? ""),
      customer: obligors.get(String(row.obligor_organisation_id ?? "")) ?? "",
      customerId: String(row.obligor_organisation_id ?? ""),
      goods: goods.get(invoiceId) ?? "",
      issued: String(row.origination_date ?? "").slice(0, 10),
      dueDate: String(row.due_date ?? "").slice(0, 10),
      faceValue: num(row.face_value),
      currency: String(row.currency ?? ""),
      price: soldPrice,
      tenorFrom: soldPrice === null ? null : dateOnly(row.sold_date),
      saleRate: rates.get(invoiceId) ?? null,
      repaid: Boolean(row.repaid),
      repaidOn: dateOnly(row.repaid_date),
    })
  }
  return facts
}

function mandateQuote(row: { face: number; apr: number; due: string; currency: string }, fx: number | null) {
  const days = daysUntilDue(today(), row.due.slice(0, 10))
  if (days === null || days < 0) return null
  const code = row.currency.trim().toUpperCase()
  const rate = code === "BRL" ? fx : 1
  if (rate === null || rate <= 0) return null
  try {
    const priced = chosenBid({ face: row.face, apr: row.apr, days, rate, currency: row.currency })
    return "error" in priced ? null : priced.rlusd
  } catch {
    return null
  }
}

export async function loadAuctionsPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  const id = session.organisationId
  const seller = session.roles.includes("seller")
  const investor = session.roles.includes("investor")
  const rows: AuctionCard[] = []

  if (seller) {
    const rounds = await sellerRounds(id)
    const open = [...rounds.entries()].filter(([, round]) => OPEN_ROUND.has(round.status))
    const auctions = await Promise.all(open.map(([invoiceId]) => loadSellerAuction(id, invoiceId)))
    for (const auction of auctions) {
      if (!auction?.round || !OPEN_ROUND.has(auction.round.status)) continue
      const invoice = auction.invoice
      rows.push({
        kind: "seller",
        id: invoice.id,
        roundId: auction.round.id,
        title: invoice.documentId,
        faceValue: invoice.face,
        currency: invoice.currency,
        deadline: auction.round.deadline,
        phase: sellerPhase(auction.round.status, auction.round.deadline),
        needsSignature: auction.round.needsSignature,
        pendingLedger: auction.round.status === "setup_pending" && !auction.round.needsSignature,
        closeSigned: auction.round.closeSigned,
        invited: auction.eligibleCount,
        responses: auction.responseCount,
        bestRlusd: auction.best?.rlusd ?? null,
        bestProceeds: auction.best?.proceeds ?? null,
        invoice: {
          documentId: invoice.documentId,
          customer: invoice.customer,
          customerId: invoice.customerId,
          goods: invoice.goods,
          issued: invoice.issued,
          dueDate: invoice.due.slice(0, 10),
          faceValue: invoice.face,
          currency: invoice.currency,
          price: invoice.sold ? invoice.soldPrice : null,
          tenorFrom: invoice.sold ? invoice.soldDate : null,
          saleRate: invoice.saleRate,
          repaid: invoice.repaid,
          repaidOn: invoice.repaidOn,
        },
      })
    }
  }

  if (investor) {
    const invitations = await loadInvestorInvitations(id)
    const visible = invitations.rows.filter((row) => OPEN_ROUND.has(row.roundStatus))
    const facts = await loadAuctionInvoices(visible.map((row) => row.invoiceId))
    const needsFx = visible.some((row) => row.currency.trim().toUpperCase() === "BRL")
    const fx = needsFx ? await frankfurterRate().catch(() => null) : null
    for (const row of visible) {
      const invoice = facts.get(row.invoiceId)
      if (!invoice) continue
      const signed = row.offerStatus === "signed"
      rows.push({
        kind: "investor",
        id: row.id,
        title: row.bucket,
        faceValue: row.face,
        currency: row.currency,
        deadline: row.deadline,
        roundStatus: row.roundStatus,
        bidState: row.state === "declined" ? "declined" : signed ? "bid" : "none",
        offerId: signed ? row.offerId : null,
        bidRlusd: signed ? row.rlusd : null,
        defaultRlusd: signed && row.rlusd !== null ? row.rlusd : mandateQuote(row, fx),
        invoice,
      })
    }
  }

  const usdRate = await loadUsdRate()
  return { rows, usdRate }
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
        "id, document_id, obligor_organisation_id, buyer_organisation_id, face_value, currency, risk_score, origination_date, due_date, sold_price, sold_date, repaid, repaid_date",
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
  const invoiceIds = (invoicesResult.data ?? []).map((row) => row.id as string)
  const [goods, saleRates] = await Promise.all([loadInvoiceGoods(supabase, invoiceIds), wonSaleRates(invoiceIds)])
  const invoices: SellerInvoiceRow[] = (invoicesResult.data ?? []).map((row) => {
    const invoiceId = row.id as string
    const unsold = !row.buyer_organisation_id
    const round = unsold && !row.repaid ? rounds.get(invoiceId) : null
    return {
      id: invoiceId,
      documentId: String(row.document_id ?? ""),
      obligor: names.get(row.obligor_organisation_id as string) ?? "",
      obligorId: String(row.obligor_organisation_id ?? ""),
      goods: goods.get(invoiceId) ?? "",
      faceValue: num(row.face_value),
      currency: String(row.currency ?? ""),
      riskScore: num(row.risk_score),
      issued: String(row.origination_date ?? "").slice(0, 10),
      dueDate: String(row.due_date ?? "").slice(0, 10),
      soldPrice: optionalNum(row.sold_price),
      soldDate: row.sold_date ? String(row.sold_date).slice(0, 10) : null,
      saleRate: unsold ? null : saleRates.get(invoiceId) ?? null,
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

export async function loadCompanyBooksPanel(organisationId: string) {
  const user = await requireUser()
  if (!("session" in user)) {
    const admin = await requireAdmin()
    if (!("ok" in admin)) throw new Error("Sign in to continue.")
  }
  const id = organisationId.trim()
  if (!id) throw new Error("That company could not be found.")
  const usdRate = await loadUsdRate()
  return loadCompanyBooks(id, usdRate)
}

export async function loadStatsPanel(address?: string) {
  const session = await currentSession(address)
  if (!session) throw new Error("Sign in to continue.")
  const usdRatePromise = loadUsdRate()
  const [stats, books, usdRate] = await Promise.all([
    loadInvestorStats(session.organisationId),
    usdRatePromise.then((rate) => loadCompanyBooks(session.organisationId, rate)),
    usdRatePromise,
  ])
  return { stats, books, usdRate }
}
