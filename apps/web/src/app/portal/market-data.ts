import { loadUsdRate } from "@/app/match/rate"
import { selectAll } from "@/lib/supabase/batch"
import { createServiceClient } from "@/lib/supabase/service"
import {
  activeSelection,
  companySelection,
  constraint,
  type MarketFilter,
  type MarketQuery,
} from "./market-query"
import { accumulatedBook, type CompanyStatsInvoice, type CompanyStatsLine, type RoleBook } from "./company-stats"
import {
  buildMarketSlice,
  invoiceMatches,
  invoiceStats,
  OPEN_AUCTION,
  type CompanyRank,
  type HistoryBook,
  type InvoiceStats,
  type MarketInvoice,
  type MarketOrganisation,
  type OpenBook,
  type DecisionStats,
  type RiskBin,
  type RoleSeries,
} from "./market-stats"

export type MarketCompanyOption = {
  id: string
  legalName: string
  companyId: string
}

export type MarketData = {
  regions: string[]
  currencies: string[]
  industries: string[]
  companyOptions: MarketCompanyOption[]
  checkedRegions: string[]
  checkedCurrencies: string[]
  checkedIndustries: string[]
  checkedCompanies: string[]
  invoices: InvoiceStats
  decision: DecisionStats
  open: OpenBook
  history: HistoryBook
  riskBins: RiskBin[]
  charts: RoleBook
  companies: CompanyRank[]
  sellerSeries: RoleSeries[]
  obligorSeries: RoleSeries[]
  usdRate: number | null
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

function dateOnly(value: unknown) {
  return String(value ?? "").slice(0, 10)
}

function sortedUnique(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort((left, right) =>
    left.localeCompare(right),
  )
}

type Loaded = {
  organisations: MarketOrganisation[]
  investorIds: Set<string>
  sellerIds: Set<string>
  industryNames: string[]
  invoices: MarketInvoice[]
  statsInvoices: CompanyStatsInvoice[]
  lines: CompanyStatsLine[]
  bucketApr: Map<string, number>
  openAuctionIds: Set<string>
}

async function loadRows(): Promise<Loaded> {
  const supabase = createServiceClient()
  const [organisations, industries, links, currencies, members, roles, invoices, buckets, rounds, lines] =
    await Promise.all([
      selectAll((from, to) =>
        supabase
          .from("organisations")
          .select("id, legal_name, company_id, country, description, risk_score")
          .order("id")
          .range(from, to),
      ),
      selectAll((from, to) => supabase.from("industries").select("id, name").order("id").range(from, to)),
      selectAll((from, to) =>
        supabase
          .from("organisation_industries")
          .select("organisation_id, industry_id")
          .order("organisation_id")
          .order("industry_id")
          .range(from, to),
      ),
      selectAll((from, to) =>
        supabase.from("organisation_currencies").select("organisation_id, currency, use").order("id").range(from, to),
      ),
      selectAll((from, to) => supabase.from("organisation_members").select("id, organisation_id").order("id").range(from, to)),
      selectAll((from, to) => supabase.from("membership_roles").select("member_id, role").order("id").range(from, to)),
      selectAll((from, to) =>
        supabase
          .from("organisation_invoices")
          .select(
            "id, document_id, seller_organisation_id, obligor_organisation_id, buyer_organisation_id, face_value, currency, risk_score, origination_date, due_date, created_at, repaid, repaid_date, repayment_amount, sold_price, sold_date, buyer_bucket_id",
          )
          .order("id")
          .range(from, to),
      ),
      selectAll((from, to) => supabase.from("organisation_buckets").select("id, apr").order("id").range(from, to)),
      selectAll((from, to) =>
        supabase
          .from("auction_rounds")
          .select("invoice_id, status")
          .in("status", [...OPEN_AUCTION])
          .order("id")
          .range(from, to),
      ),
      selectAll((from, to) =>
        supabase.from("organisation_invoice_lines").select("invoice_id, product, unit, amount").order("id").range(from, to),
      ),
    ])

  const industryName = new Map(industries.map((row) => [row.id as string, row.name as string]))
  const industriesByOrg = new Map<string, string[]>()
  for (const link of links) {
    const name = industryName.get(link.industry_id as string)
    if (!name) continue
    const list = industriesByOrg.get(link.organisation_id as string) ?? []
    list.push(name)
    industriesByOrg.set(link.organisation_id as string, list)
  }
  const currenciesByOrg = new Map<string, string[]>()
  for (const row of currencies) {
    if (row.use !== "invoices") continue
    const list = currenciesByOrg.get(row.organisation_id as string) ?? []
    list.push(String(row.currency))
    currenciesByOrg.set(row.organisation_id as string, list)
  }

  const organisationRows: MarketOrganisation[] = organisations.map((row) => ({
    id: row.id as string,
    legalName: row.legal_name as string,
    companyId: row.company_id as string,
    country: row.country as string,
    description: (row.description as string) || "",
    riskScore: num(row.risk_score),
    industries: sortedUnique(industriesByOrg.get(row.id as string) ?? []),
    invoiceCurrencies: sortedUnique((currenciesByOrg.get(row.id as string) ?? []).map((code) => code.toUpperCase())),
  }))

  const invoiceRows: MarketInvoice[] = invoices.map((row) => ({
    id: row.id as string,
    documentId: row.document_id as string,
    sellerId: row.seller_organisation_id as string,
    obligorId: row.obligor_organisation_id as string,
    faceValue: num(row.face_value),
    currency: String(row.currency),
    riskScore: num(row.risk_score),
    originationDate: dateOnly(row.origination_date),
    dueDate: dateOnly(row.due_date),
    repaid: Boolean(row.repaid),
    soldPrice: optionalNum(row.sold_price),
    soldDate: dateOnly(row.sold_date) || null,
    buyerBucketId: (row.buyer_bucket_id as string | null) ?? null,
  }))
  const statsInvoices: CompanyStatsInvoice[] = invoices.map((row) => ({
    id: row.id as string,
    sellerId: row.seller_organisation_id as string,
    obligorId: row.obligor_organisation_id as string,
    buyerOrganisationId: typeof row.buyer_organisation_id === "string" ? row.buyer_organisation_id : null,
    faceValue: num(row.face_value),
    currency: String(row.currency ?? ""),
    riskScore: num(row.risk_score),
    originationDate: dateOnly(row.origination_date),
    dueDate: dateOnly(row.due_date),
    createdAt: dateOnly(row.created_at),
    soldPrice: optionalNum(row.sold_price),
    soldDate: dateOnly(row.sold_date) || null,
    repaid: Boolean(row.repaid),
    repaidDate: dateOnly(row.repaid_date) || null,
    repaymentAmount: num(row.repayment_amount),
    buyerBucketId: typeof row.buyer_bucket_id === "string" ? row.buyer_bucket_id : null,
  }))
  const lineRows: CompanyStatsLine[] = lines.map((row) => ({
    invoiceId: String(row.invoice_id),
    product: String(row.product ?? ""),
    unit: String(row.unit ?? ""),
    amount: num(row.amount),
  }))

  const bucketApr = new Map<string, number>()
  for (const row of buckets) bucketApr.set(row.id as string, num(row.apr))

  const investorMembers = new Set<string>()
  const sellerMembers = new Set<string>()
  for (const row of roles) {
    if (row.role === "investor") investorMembers.add(row.member_id as string)
    if (row.role === "seller") sellerMembers.add(row.member_id as string)
  }
  const investorIds = new Set<string>()
  const sellerIds = new Set<string>()
  for (const member of members) {
    const organisationId = member.organisation_id as string
    if (investorMembers.has(member.id as string)) investorIds.add(organisationId)
    if (sellerMembers.has(member.id as string)) sellerIds.add(organisationId)
  }

  const openAuctionIds = new Set<string>()
  for (const row of rounds) {
    const invoiceId = String(row.invoice_id ?? "")
    if (invoiceId && OPEN_AUCTION.has(String(row.status ?? ""))) openAuctionIds.add(invoiceId)
  }

  return {
    organisations: organisationRows,
    investorIds,
    sellerIds,
    industryNames: sortedUnique(industries.map((row) => String(row.name))),
    invoices: invoiceRows,
    statsInvoices,
    lines: lineRows,
    bucketApr,
    openAuctionIds,
  }
}

function invoiceCurrencies(invoices: MarketInvoice[]) {
  return invoices.map((invoice) => invoice.currency.trim().toUpperCase()).filter(Boolean)
}

function includeCompany(id: string, investorIds: Set<string>, sellerIds: Set<string>) {
  return !investorIds.has(id) || sellerIds.has(id)
}

function marketFilter(
  query: MarketQuery,
  regions: string[],
  currencies: string[],
  industries: string[],
  companies: string[],
): MarketFilter {
  return {
    regions: constraint(regions, activeSelection(query.applied, regions, query.regions)),
    currencies: constraint(currencies, activeSelection(query.applied, currencies, query.currencies)),
    industries: constraint(industries, activeSelection(query.applied, industries, query.industries)),
    companies: constraint(companies, companySelection(query.companyScope, companies, query.companies)),
    features: [],
    riskLow: query.riskLow,
    riskHigh: query.riskHigh,
  }
}

export async function loadMarket(query: MarketQuery): Promise<MarketData> {
  const [loaded, usdRate] = await Promise.all([loadRows(), loadUsdRate()])
  const regions = sortedUnique(loaded.organisations.map((org) => org.country))
  const currencies = sortedUnique([
    ...loaded.organisations.flatMap((org) => org.invoiceCurrencies),
    ...invoiceCurrencies(loaded.invoices),
  ])
  const industries = loaded.industryNames
  const partyIds = new Set(loaded.invoices.flatMap((invoice) => [invoice.sellerId, invoice.obligorId]))
  const companyOptions = loaded.organisations
    .filter((org) => partyIds.has(org.id) || includeCompany(org.id, loaded.investorIds, loaded.sellerIds))
    .map((org) => ({ id: org.id, legalName: org.legalName, companyId: org.companyId }))
    .sort((left, right) => left.legalName.localeCompare(right.legalName))
  const companyIds = companyOptions.map((company) => company.id)
  const filter = marketFilter(query, regions, currencies, industries, companyIds)
  const byId = new Map(loaded.organisations.map((org) => [org.id, org]))
  const today = new Date().toISOString().slice(0, 10)
  const matchedInvoices = loaded.invoices.filter((invoice) => invoiceMatches(invoice, byId.get(invoice.sellerId), filter))
  const slice = buildMarketSlice({
    invoices: matchedInvoices,
    orgs: loaded.organisations.map((org) => ({ id: org.id, legalName: org.legalName, riskScore: org.riskScore })),
    openAuctionIds: loaded.openAuctionIds,
    bucketApr: loaded.bucketApr,
    rate: usdRate,
    today,
    book: query.book,
    window: query.window,
  })
  const shown = new Set(slice.rows.map((row) => row.id))
  const charts = accumulatedBook({
    organisationId: "",
    invoices: loaded.statsInvoices.filter((invoice) => shown.has(invoice.id)),
    rounds: [],
    invitations: [],
    offers: [],
    lines: loaded.lines.filter((line) => shown.has(line.invoiceId)),
    bucketAprs: [...loaded.bucketApr.entries()].map(([id, apr]) => ({ id, apr })),
    names: loaded.organisations.map((org) => ({ id: org.id, name: org.legalName })),
    today,
    usdRate,
  })
  return {
    regions,
    currencies,
    industries,
    companyOptions,
    checkedRegions: activeSelection(query.applied, regions, query.regions),
    checkedCurrencies: activeSelection(query.applied, currencies, query.currencies),
    checkedIndustries: activeSelection(query.applied, industries, query.industries),
    checkedCompanies: companySelection(query.companyScope, companyIds, query.companies),
    invoices: invoiceStats(matchedInvoices, usdRate, today),
    decision: slice.decision,
    open: slice.open,
    history: slice.history,
    riskBins: slice.riskBins,
    charts,
    companies: slice.companies,
    sellerSeries: slice.sellerSeries,
    obligorSeries: slice.obligorSeries,
    usdRate,
  }
}
