import { loadUsdRate } from "@/app/match/rate"
import { readDisplayedFunds } from "@/portfolio/capture"
import type { FeatureChoice } from "./market-query"
import { roundMoney, toRlusd } from "@/app/sandbox/settle"
import { featureChoicesByBucket, loadBucketFeatureLinks } from "@/lib/bucket-features"
import { selectAll, selectIn } from "@/lib/supabase/batch"
import { createServiceClient } from "@/lib/supabase/service"
import type { PortfolioPoint } from "./chart-model"
import { formatGoods } from "./format"
import type { MoneyRow } from "./money-value"

export type DashboardBucket = {
  id: string
  name: string
  status: string
  riskLow: number
  riskHigh: number
  faceMin: number
  faceMax: number
  tenorMin: number | null
  tenorMax: number | null
  industries: string[]
  countries: string[]
  currencies: string[]
  apr: number
  exposureKind: string
  exposureLimitUsd: number | null
  exposureLimitPercent: number | null
  featureChoices: FeatureChoice[]
}

export type DashboardFeature = {
  id: string
  name: string
}

export type DashboardPosition = {
  id: string
  documentId: string
  customer: string
  customerId: string
  goods: string
  issued: string
  faceValue: number
  currency: string
  soldPrice: number | null
  soldDate: string | null
  saleRate: number | null
  dueDate: string
  repaidOn: string | null
  buckets: string[]
  status: string
}

export type DashboardHistoryInvoice = {
  documentId: string
  customer: string
  customerId: string
  goods: string
  issued: string
  dueDate: string
  faceValue: number
  currency: string
  soldPrice: number | null
  soldDate: string | null
  saleRate: number | null
  repaid: boolean
  repaidOn: string | null
  buckets: string[]
  buyer: string | null
}

export type DashboardHistoryItem = {
  id: string
  type: "deposit" | "withdrawal" | "purchase" | "sale" | "repayment"
  amount: number | null
  unit: string
  at: string | null
  status: string
  detail: string
  invoice: DashboardHistoryInvoice | null
}

export type DashboardStats = {
  profitLoss: number | null
  profitRows: MoneyRow[]
  volumeRows: MoneyRow[]
  positions: number
  biggestWin: MoneyRow | null
  joined: string | null
}

export type InvestorShell = {
  movementsReady: boolean
  legalName: string
  available: number
  reserved: number
  portfolio: number | null
  series: PortfolioPoint[]
  usdRate: number | null
}

export type InvestorBuckets = {
  buckets: DashboardBucket[]
  features: DashboardFeature[]
}

type ServiceClient = ReturnType<typeof createServiceClient>

type InvoiceRow = {
  id: unknown
  document_id: unknown
  obligor_organisation_id: unknown
  buyer_bucket_id: unknown
  face_value: unknown
  currency: unknown
  sold_price: unknown
  sold_date: unknown
  origination_date: unknown
  due_date: unknown
  repayment_amount: unknown
  repaid: unknown
  repaid_date: unknown
  created_at: unknown
}

type SoldInvoiceRow = InvoiceRow & {
  buyer_organisation_id: unknown
}

type MovementRow = {
  id: unknown
  kind: unknown
  amount: unknown
  created_at: unknown
  invoice_id: unknown
}

const invoiceColumns =
  "id, document_id, obligor_organisation_id, buyer_bucket_id, face_value, currency, sold_price, sold_date, origination_date, due_date, repayment_amount, repaid, repaid_date, created_at"

function num(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function optionalNum(value: unknown) {
  if (value === null || value === undefined || value === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function textList(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

function dateOnly(value: unknown) {
  return String(value ?? "").slice(0, 10)
}

function soldOn(value: unknown) {
  const date = dateOnly(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
}

export async function wonSaleRates(invoiceIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(invoiceIds.filter(Boolean))]
  const rates = new Map<string, number>()
  if (ids.length === 0) return rates
  const supabase = createServiceClient()
  const data = await selectIn(ids, (chunk, from, to) =>
    supabase
      .from("invoice_offers")
      .select("invoice_id, fx_rate")
      .in("invoice_id", chunk)
      .eq("status", "won")
      .order("id")
      .range(from, to),
  )
  for (const row of data) {
    const id = String(row.invoice_id)
    if (rates.has(id)) continue
    const rate = Number(row.fx_rate)
    if (Number.isFinite(rate) && rate > 0) rates.set(id, rate)
  }
  return rates
}

function addMoney(rows: Map<string, number>, currency: string, amount: number) {
  const code = currency.trim().toUpperCase() || currency
  rows.set(code, (rows.get(code) ?? 0) + amount)
}

function moneyRows(rows: Map<string, number>): MoneyRow[] {
  return [...rows.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amount]) => ({ currency, amount }))
}

async function loadInvoices(supabase: ServiceClient, organisationId: string, repaid?: boolean) {
  const rows = await selectAll((from, to) => {
    let query = supabase.from("organisation_invoices").select(invoiceColumns).eq("buyer_organisation_id", organisationId)
    if (repaid !== undefined) query = query.eq("repaid", repaid)
    return query.order("id").range(from, to)
  })
  return rows as unknown as InvoiceRow[]
}

async function loadSoldInvoices(supabase: ServiceClient, organisationId: string) {
  const rows = await selectAll((from, to) =>
    supabase
      .from("organisation_invoices")
      .select(`${invoiceColumns}, buyer_organisation_id`)
      .eq("seller_organisation_id", organisationId)
      .not("buyer_organisation_id", "is", null)
      .order("id")
      .range(from, to),
  )
  return rows as unknown as SoldInvoiceRow[]
}

function loadMovements(): MovementRow[] {
  return []
}

async function organisationNames(supabase: ServiceClient, ids: string[]) {
  const unique = [...new Set(ids.filter((id) => id.length > 0))]
  if (unique.length === 0) return new Map<string, string>()
  const rows = await selectIn(unique, (chunk, from, to) =>
    supabase.from("organisations").select("id, legal_name").in("id", chunk).order("id").range(from, to),
  )
  return new Map(rows.map((row) => [row.id as string, row.legal_name as string]))
}

async function obligorNames(supabase: ServiceClient, rows: InvoiceRow[]) {
  return organisationNames(
    supabase,
    rows.map((row) => String(row.obligor_organisation_id)),
  )
}

async function bucketNames(supabase: ServiceClient, organisationId: string, rows: InvoiceRow[]) {
  const ids = [...new Set(rows.map((row) => String(row.buyer_bucket_id ?? "")).filter((id) => id.length > 0))]
  if (ids.length === 0) return new Map<string, string>()
  const result = await supabase
    .from("organisation_buckets")
    .select("id, name")
    .eq("organisation_id", organisationId)
    .in("id", ids)
  if (result.error) throw new Error(result.error.message)
  return new Map((result.data ?? []).map((row) => [row.id as string, row.name as string]))
}

function invoiceLabels(row: InvoiceRow, obligorName: Map<string, string>, bucketName: Map<string, string>) {
  const obligor = obligorName.get(String(row.obligor_organisation_id)) || "Invoice"
  const bucket = bucketName.get(String(row.buyer_bucket_id ?? "")) ?? "Mandate"
  return { obligor, bucket, currency: String(row.currency) }
}

async function invoiceGoods(supabase: ServiceClient, invoiceIds: string[]) {
  const goods = new Map<string, string>()
  if (invoiceIds.length === 0) return goods
  const lines = await selectIn(invoiceIds, (chunk, from, to) =>
    supabase
      .from("organisation_invoice_lines")
      .select("invoice_id, product, amount, unit")
      .in("invoice_id", chunk)
      .order("id")
      .range(from, to),
  )
  const grouped = new Map<string, { product: string; unit: string; amount: number }[]>()
  for (const row of lines) {
    const invoiceId = row.invoice_id as string
    const list = grouped.get(invoiceId) ?? []
    list.push({ product: String(row.product ?? ""), unit: String(row.unit ?? ""), amount: num(row.amount) })
    grouped.set(invoiceId, list)
  }
  for (const [invoiceId, lines] of grouped) goods.set(invoiceId, formatGoods(lines))
  return goods
}

async function matchedBuckets(supabase: ServiceClient, organisationId: string, rows: InvoiceRow[]) {
  const byInvoice = new Map<string, string[]>()
  const invoiceIds = rows.map((row) => String(row.id))
  if (invoiceIds.length === 0) return byInvoice
  const invitations = await selectIn(invoiceIds, (chunk, from, to) =>
    supabase
      .from("auction_invitations")
      .select("invoice_id, bucket_id")
      .eq("investor_organisation_id", organisationId)
      .in("invoice_id", chunk)
      .order("id")
      .range(from, to),
  )

  const bucketIds = new Set<string>()
  for (const row of rows) {
    const id = String(row.buyer_bucket_id ?? "")
    if (id) bucketIds.add(id)
  }
  for (const row of invitations) bucketIds.add(String(row.bucket_id))
  const names = new Map<string, string>()
  if (bucketIds.size > 0) {
    const buckets = await supabase.from("organisation_buckets").select("id, name").in("id", [...bucketIds])
    if (buckets.error) throw new Error(buckets.error.message)
    for (const row of buckets.data ?? []) names.set(row.id as string, String(row.name ?? ""))
  }

  const seen = new Map<string, Set<string>>()
  function add(invoiceId: string, bucketId: string) {
    const name = names.get(bucketId)
    if (!name) return
    const ids = seen.get(invoiceId) ?? new Set<string>()
    if (ids.has(bucketId)) return
    ids.add(bucketId)
    seen.set(invoiceId, ids)
    const list = byInvoice.get(invoiceId) ?? []
    list.push(name)
    byInvoice.set(invoiceId, list)
  }
  for (const row of invitations) add(String(row.invoice_id), String(row.bucket_id))
  for (const row of rows) {
    const id = String(row.buyer_bucket_id ?? "")
    if (id) add(String(row.id), id)
  }
  return byInvoice
}

function positionFrom(
  row: InvoiceRow,
  obligorName: Map<string, string>,
  buckets: string[],
  goods: string,
  status: string,
  saleRate: number | null,
): DashboardPosition {
  const obligor = obligorName.get(String(row.obligor_organisation_id)) || "—"
  return {
    id: String(row.id),
    documentId: String(row.document_id ?? ""),
    customer: obligor,
    customerId: String(row.obligor_organisation_id ?? ""),
    goods,
    issued: dateOnly(row.origination_date),
    faceValue: num(row.face_value),
    currency: String(row.currency),
    soldPrice: optionalNum(row.sold_price),
    soldDate: soldOn(row.sold_date),
    saleRate,
    dueDate: dateOnly(row.due_date),
    repaidOn: row.repaid && row.repaid_date ? dateOnly(row.repaid_date) : null,
    buckets,
    status,
  }
}

async function positionsFor(organisationId: string, repaid?: boolean) {
  const supabase = createServiceClient()
  const rows = await loadInvoices(supabase, organisationId, repaid)
  const invoiceIds = rows.map((row) => String(row.id))
  const [obligors, buckets, goods, saleRates] = await Promise.all([
    obligorNames(supabase, rows),
    matchedBuckets(supabase, organisationId, rows),
    invoiceGoods(supabase, invoiceIds),
    wonSaleRates(invoiceIds),
  ])
  return rows
    .filter((row) => repaid !== false || !row.repaid)
    .map((row) =>
      positionFrom(
        row,
        obligors,
        buckets.get(String(row.id)) ?? [],
        goods.get(String(row.id)) ?? "",
        row.repaid ? "repaid" : "open",
        saleRates.get(String(row.id)) ?? null,
      ),
    )
}

function historyInvoice(
  row: InvoiceRow,
  obligorName: Map<string, string>,
  goods: Map<string, string>,
  buckets: string[],
  buyer: string | null,
  saleRate: number | null,
): DashboardHistoryInvoice {
  return {
    documentId: String(row.document_id ?? ""),
    customer: obligorName.get(String(row.obligor_organisation_id)) || "—",
    customerId: String(row.obligor_organisation_id ?? ""),
    goods: goods.get(String(row.id)) ?? "",
    issued: dateOnly(row.origination_date),
    dueDate: dateOnly(row.due_date),
    faceValue: num(row.face_value),
    currency: String(row.currency),
    soldPrice: optionalNum(row.sold_price),
    soldDate: soldOn(row.sold_date),
    saleRate,
    repaid: Boolean(row.repaid),
    repaidOn: row.repaid && row.repaid_date ? dateOnly(row.repaid_date) : null,
    buckets,
    buyer,
  }
}

function historyBuckets(row: InvoiceRow, matched: Map<string, string[]>, bucketName: Map<string, string>) {
  const names = matched.get(String(row.id))
  if (names && names.length > 0) return names
  const name = bucketName.get(String(row.buyer_bucket_id ?? ""))
  return name ? [name] : []
}

function historyFrom(
  rows: InvoiceRow[],
  obligorName: Map<string, string>,
  bucketName: Map<string, string>,
  movementRows: MovementRow[],
  sales: SoldInvoiceRow[] = [],
  buyerName: Map<string, string> = new Map(),
  goods: Map<string, string> = new Map(),
  purchaseBuckets: Map<string, string[]> = new Map(),
  saleRates: Map<string, number> = new Map(),
) {
  const history: DashboardHistoryItem[] = []
  const repaymentInvoices = new Set(
    movementRows
      .filter((row) => row.kind === "repayment" && typeof row.invoice_id === "string")
      .map((row) => row.invoice_id as string),
  )
  const purchaseById = new Map(rows.map((row) => [String(row.id), row]))
  const obligorByInvoice = new Map<string, string>()

  for (const row of sales) {
    const buyerId = String(row.buyer_organisation_id ?? "")
    const obligor = obligorName.get(String(row.obligor_organisation_id)) || "Invoice"
    const buyer = buyerName.get(buyerId) || "Buyer"
    history.push({
      id: `sale:${String(row.id)}`,
      type: "sale",
      amount: optionalNum(row.sold_price),
      unit: String(row.currency),
      at: row.sold_date ? dateOnly(row.sold_date) : String(row.created_at ?? ""),
      status: "sold",
      detail: `${obligor} · ${buyer}`,
      invoice: historyInvoice(row, obligorName, goods, [], buyer, saleRates.get(String(row.id)) ?? null),
    })
  }

  for (const row of rows) {
    const sold = optionalNum(row.sold_price)
    const { obligor, bucket, currency } = invoiceLabels(row, obligorName, bucketName)
    const invoice = historyInvoice(
      row,
      obligorName,
      goods,
      historyBuckets(row, purchaseBuckets, bucketName),
      null,
      saleRates.get(String(row.id)) ?? null,
    )
    obligorByInvoice.set(String(row.id), obligor)
    history.push({
      id: `purchase:${String(row.id)}`,
      type: "purchase",
      amount: sold,
      unit: currency,
      at: row.sold_date ? dateOnly(row.sold_date) : String(row.created_at ?? ""),
      status: "bought",
      detail: `${obligor} · ${bucket}`,
      invoice,
    })
    if (row.repaid && sold !== null && !repaymentInvoices.has(String(row.id))) {
      history.push({
        id: `repayment:${String(row.id)}`,
        type: "repayment",
        amount: num(row.repayment_amount),
        unit: currency,
        at: row.repaid_date ? dateOnly(row.repaid_date) : dateOnly(row.due_date) || null,
        status: "repaid",
        detail: obligor,
        invoice,
      })
    }
  }

  for (const row of movementRows) {
    const kind = row.kind === "withdrawal" ? "withdrawal" : row.kind === "repayment" ? "repayment" : "deposit"
    const invoiceId = typeof row.invoice_id === "string" ? row.invoice_id : ""
    const source = kind === "repayment" ? purchaseById.get(invoiceId) : undefined
    history.push({
      id: `${kind}:${String(row.id)}`,
      type: kind,
      amount: num(row.amount),
      unit: "RLUSD",
      at: String(row.created_at),
      status: kind === "repayment" ? "repaid" : "recorded",
      detail:
        kind === "repayment"
          ? obligorByInvoice.get(invoiceId) || "Repayment"
          : kind === "deposit"
            ? "Deposit"
            : "Withdrawal",
      invoice: source
        ? historyInvoice(
            source,
            obligorName,
            goods,
            historyBuckets(source, purchaseBuckets, bucketName),
            null,
            saleRates.get(String(source.id)) ?? null,
          )
        : null,
    })
  }

  history.sort((left, right) => {
    const leftAt = left.at ? Date.parse(left.at) : 0
    const rightAt = right.at ? Date.parse(right.at) : 0
    return rightAt - leftAt
  })
  return history
}

function statsFrom(rows: InvoiceRow[], usdRate: number | null, joined: string | null): DashboardStats {
  const volumeByCurrency = new Map<string, number>()
  const profitByCurrency = new Map<string, number>()
  let profit = 0
  let profitUsd = 0
  let profitConvertible = usdRate !== null
  let counted = false
  let openPositions = 0
  let biggest: { amount: number; currency: string; score: number } | null = null

  for (const row of rows) {
    const sold = optionalNum(row.sold_price)
    const currency = String(row.currency)
    if (sold !== null) addMoney(volumeByCurrency, currency, sold)
    if (!row.repaid) openPositions += 1
    if (row.repaid && sold !== null) {
      const gain = num(row.repayment_amount) - sold
      profit += gain
      addMoney(profitByCurrency, currency, gain)
      counted = true
      const gainUsd = usdRate === null ? null : toRlusd(gain, currency, usdRate)
      if (gainUsd === null) profitConvertible = false
      else profitUsd += gainUsd
      const score = gainUsd ?? gain
      if (gain > 0 && (biggest === null || score > biggest.score)) biggest = { amount: gain, currency, score }
    }
  }

  return {
    profitLoss: counted ? (profitConvertible ? roundMoney(profitUsd) : profit) : null,
    profitRows: moneyRows(profitByCurrency),
    volumeRows: moneyRows(volumeByCurrency),
    positions: openPositions,
    biggestWin: biggest ? { amount: biggest.amount, currency: biggest.currency } : null,
    joined,
  }
}

export async function loadInvestorShell(organisationId: string): Promise<InvestorShell> {
  const supabase = createServiceClient()
  let wallet: { available: number; reserved: number } | null = null
  try {
    wallet = await readDisplayedFunds(supabase, organisationId)
  } catch {
    wallet = null
  }
  const [organisation, snapshots, usdRate] = await Promise.all([
    supabase.from("organisations").select("legal_name").eq("id", organisationId).maybeSingle(),
    supabase
      .from("organisation_portfolio_snapshots")
      .select("captured_at, available_rlusd, reserved_rlusd, outstanding_rlusd, portfolio_rlusd")
      .eq("organisation_id", organisationId)
      .order("captured_at", { ascending: true }),
    loadUsdRate(),
  ])

  const failed = [organisation, snapshots].find((result) => result.error)
  if (failed?.error) throw new Error(failed.error.message)

  const series: PortfolioPoint[] = (snapshots.data ?? []).map((row) => ({
    capturedAt: String(row.captured_at),
    cash: num(row.available_rlusd),
    invoices: num(row.outstanding_rlusd),
    portfolio: num(row.portfolio_rlusd),
  }))
  const latest = series[series.length - 1]
  const reserved = num(snapshots.data?.[snapshots.data.length - 1]?.reserved_rlusd)

  return {
    movementsReady: true,
    legalName: (organisation.data?.legal_name as string) || "",
    available: wallet?.available ?? latest?.cash ?? 0,
    reserved: wallet?.reserved ?? reserved,
    portfolio: latest ? latest.portfolio : null,
    series,
    usdRate,
  }
}

export async function loadInvestorBuckets(organisationId: string): Promise<InvestorBuckets> {
  const supabase = createServiceClient()
  const [bucketsResult, featuresResult] = await Promise.all([
    supabase
      .from("organisation_buckets")
      .select(
        "id, name, status, risk_low, risk_high, face_min, face_max, tenor_min, tenor_max, industries, countries, currencies, apr, exposure_kind, exposure_limit_usd, exposure_limit_percent, created_at",
      )
      .eq("organisation_id", organisationId)
      .order("created_at", { ascending: false }),
    supabase.from("bucket_features").select("id, name").order("name"),
  ])
  const failed = [bucketsResult, featuresResult].find((result) => result.error)
  if (failed?.error) throw new Error(failed.error.message)

  const bucketRows = bucketsResult.data ?? []
  const links = await loadBucketFeatureLinks(
    supabase,
    bucketRows.map((row) => row.id as string),
  )
  const featuresByBucket = featureChoicesByBucket(links)
  const buckets: DashboardBucket[] = bucketRows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    status: row.status as string,
    riskLow: num(row.risk_low),
    riskHigh: num(row.risk_high),
    faceMin: num(row.face_min),
    faceMax: num(row.face_max),
    tenorMin: optionalNum(row.tenor_min),
    tenorMax: optionalNum(row.tenor_max),
    industries: textList(row.industries),
    countries: textList(row.countries),
    currencies: textList(row.currencies),
    apr: num(row.apr),
    exposureKind: row.exposure_kind as string,
    exposureLimitUsd: optionalNum(row.exposure_limit_usd),
    exposureLimitPercent: optionalNum(row.exposure_limit_percent),
    featureChoices: featuresByBucket.get(row.id as string) ?? [],
  }))

  return {
    buckets,
    features: (featuresResult.data ?? []).map((row) => ({ id: row.id as string, name: row.name as string })),
  }
}

export async function loadInvestorPositions(organisationId: string): Promise<DashboardPosition[]> {
  return positionsFor(organisationId, false)
}

export async function loadBoughtInvoices(organisationId: string): Promise<DashboardPosition[]> {
  return positionsFor(organisationId)
}

export async function loadInvestorHistory(organisationId: string): Promise<DashboardHistoryItem[]> {
  const supabase = createServiceClient()
  const [rows, movements, sales] = await Promise.all([
    loadInvoices(supabase, organisationId),
    loadMovements(),
    loadSoldInvoices(supabase, organisationId),
  ])
  const invoiceIds = [...new Set([...rows, ...sales].map((row) => String(row.id)))]
  const [obligors, buckets, buyers, goods, purchaseBuckets, saleRates] = await Promise.all([
    obligorNames(supabase, [...rows, ...sales]),
    bucketNames(supabase, organisationId, rows),
    organisationNames(
      supabase,
      sales.map((row) => String(row.buyer_organisation_id ?? "")),
    ),
    invoiceGoods(supabase, invoiceIds),
    matchedBuckets(supabase, organisationId, rows),
    wonSaleRates(invoiceIds),
  ])
  return historyFrom(rows, obligors, buckets, movements, sales, buyers, goods, purchaseBuckets, saleRates)
}

export async function loadInvestorStats(organisationId: string): Promise<DashboardStats> {
  const supabase = createServiceClient()
  const [organisation, rows, usdRate] = await Promise.all([
    supabase.from("organisations").select("created_at").eq("id", organisationId).maybeSingle(),
    loadInvoices(supabase, organisationId),
    loadUsdRate(),
  ])
  if (organisation.error) throw new Error(organisation.error.message)
  const joined = organisation.data?.created_at ? String(organisation.data.created_at) : null
  return statsFrom(rows, usdRate, joined)
}
