import { roundMoney, toRlusd } from "@/app/sandbox/settle"
import type { FeatureChoice, MarketBook, MarketFilter, MarketWindow } from "./market-query"

export type MarketOrganisation = {
  id: string
  legalName: string
  companyId: string
  country: string
  description: string
  riskScore: number
  industries: string[]
  invoiceCurrencies: string[]
}

export type MarketInvoice = {
  id: string
  documentId: string
  sellerId: string
  obligorId: string
  faceValue: number
  currency: string
  riskScore: number
  originationDate: string
  dueDate: string
  repaid: boolean
  soldPrice: number | null
  soldDate: string | null
  buyerBucketId: string | null
}

export type MarketBucket = {
  id: string
  organisationId: string
  name: string
  status: string
  riskLow: number
  riskHigh: number
  industries: string[]
  countries: string[]
  currencies: string[]
  featureChoices: FeatureChoice[]
  apr: number
  exposureKind: string
  exposureLimitUsd: number | null
  exposureLimitPercent: number | null
  exposureUsedUsd: number
}

export type CurrencyFace = {
  currency: string
  sum: number
  average: number
  median: number
}

export type InvoiceStats = {
  count: number
  face: CurrencyFace[]
  usd: { sum: number; average: number | null; median: number | null } | null
  averageTenor: number | null
  medianTenor: number | null
  averageRisk: number | null
  medianRisk: number | null
}

export type ProductTotal = {
  product: string
  unit: string
  count: number
  amount: number
}

function norm(value: string) {
  return value.trim().toLowerCase()
}

function listed(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean)
}

export function overlaps(left: string[], right: string[]) {
  const wanted = new Set(right.map(norm).filter(Boolean))
  return listed(left).some((value) => wanted.has(norm(value)))
}

export function weightedAverage(rows: { apr: number; amount: number }[]) {
  const usable = rows.filter((row) => row.amount > 0)
  const total = usable.reduce((sum, row) => sum + row.amount, 0)
  if (total <= 0) return null
  return usable.reduce((sum, row) => sum + row.apr * row.amount, 0) / total
}

export type CapacityLevel = {
  apr: number
  amount: number
  cumulative: number
}

export function capacityLadder(rows: { apr: number; amount: number }[]): CapacityLevel[] {
  const usable = rows
    .filter((row) => Number.isFinite(row.apr) && Number.isFinite(row.amount) && row.amount > 0)
    .sort((left, right) => left.apr - right.apr)
  const levels: CapacityLevel[] = []
  for (const row of usable) {
    const previous = levels[levels.length - 1]
    if (previous && previous.apr === row.apr) {
      previous.amount += row.amount
      previous.cumulative += row.amount
      continue
    }
    levels.push({
      apr: row.apr,
      amount: row.amount,
      cumulative: (previous?.cumulative ?? 0) + row.amount,
    })
  }
  return levels
}

export type SoldDay = {
  date: string
  amount: number
}

export function saleApr(face: number, soldPrice: number, soldDate: string, dueDate: string, bucketApr: number | null) {
  if (bucketApr !== null && Number.isFinite(bucketApr)) return bucketApr
  const days = tenorDays(soldDate, dueDate)
  if (days === null || days <= 0 || face <= 0) return null
  const apr = ((face - soldPrice) * 365) / (face * days)
  return Number.isFinite(apr) ? apr : null
}

function faceUsd(face: number, currency: string, rate: number | null) {
  const code = currency.trim().toUpperCase()
  if (code === "USD" || code === "RLUSD") return roundMoney(face)
  if (rate === null) return null
  return toRlusd(face, currency, rate)
}

export function soldBooks(invoices: MarketInvoice[], bucketApr: Map<string, number>, rate: number | null) {
  const days = new Map<string, number>()
  const levels: { apr: number; amount: number }[] = []
  let skipped = 0
  for (const invoice of invoices) {
    if (invoice.soldPrice === null || !invoice.soldDate) continue
    const amount = faceUsd(invoice.faceValue, invoice.currency, rate)
    if (amount === null || amount <= 0) {
      skipped += 1
      continue
    }
    days.set(invoice.soldDate, (days.get(invoice.soldDate) ?? 0) + amount)
    const apr = saleApr(
      invoice.faceValue,
      invoice.soldPrice,
      invoice.soldDate,
      invoice.dueDate,
      invoice.buyerBucketId ? (bucketApr.get(invoice.buyerBucketId) ?? null) : null,
    )
    if (apr !== null) levels.push({ apr, amount })
  }
  return {
    days: [...days.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, amount]) => ({ date, amount })),
    levels: capacityLadder(levels),
    skipped,
  }
}

export function dueByDay(invoices: MarketInvoice[], rate: number | null) {
  const days = new Map<string, number>()
  let skipped = 0
  for (const invoice of invoices) {
    if (!invoice.dueDate) {
      skipped += 1
      continue
    }
    const amount = faceUsd(invoice.faceValue, invoice.currency, rate)
    if (amount === null || amount <= 0) {
      skipped += 1
      continue
    }
    days.set(invoice.dueDate, (days.get(invoice.dueDate) ?? 0) + amount)
  }
  return {
    days: [...days.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, amount]) => ({ date, amount })),
    skipped,
  }
}

export type RiskBar = {
  score: number
  amount: number
}

export function faceByRisk(invoices: MarketInvoice[], rate: number | null) {
  const groups = new Map<number, number>()
  let skipped = 0
  for (const invoice of invoices) {
    const amount = faceUsd(invoice.faceValue, invoice.currency, rate)
    if (amount === null || amount <= 0 || !Number.isFinite(invoice.riskScore)) {
      skipped += 1
      continue
    }
    groups.set(invoice.riskScore, (groups.get(invoice.riskScore) ?? 0) + amount)
  }
  return {
    bars: [...groups.entries()]
      .sort(([left], [right]) => left - right)
      .map(([score, amount]) => ({ score, amount })),
    skipped,
  }
}

export function weightedMedian(rows: { apr: number; amount: number }[]) {
  const usable = rows.filter((row) => row.amount > 0).sort((left, right) => left.apr - right.apr)
  const total = usable.reduce((sum, row) => sum + row.amount, 0)
  if (total <= 0) return null
  let seen = 0
  const half = total / 2
  for (const row of usable) {
    seen += row.amount
    if (seen >= half) return row.apr
  }
  return usable[usable.length - 1]?.apr ?? null
}

export function average(values: number[]) {
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function median(values: number[]) {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2
  return sorted[mid]
}

export function tenorDays(origin: string, due: string) {
  const start = Date.parse(`${origin.slice(0, 10)}T00:00:00Z`)
  const end = Date.parse(`${due.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  return Math.round((end - start) / 86_400_000)
}

function categoryPass(values: string[], selected: string[] | null) {
  if (selected === null) return true
  if (selected.length === 0) return false
  return overlaps(values, selected)
}

export function featuresPass(bucketChoices: FeatureChoice[], filter: FeatureChoice[]) {
  const modes = new Map(bucketChoices.map((choice) => [choice.id, choice.mode]))
  return filter.every((choice) => {
    if (choice.mode === "any") return true
    return (modes.get(choice.id) ?? "any") === choice.mode
  })
}

export function organisationMatches(org: MarketOrganisation, filter: MarketFilter) {
  if (!categoryPass([org.id], filter.companies)) return false
  if (!categoryPass([org.country], filter.regions)) return false
  if (filter.riskLow !== null && org.riskScore < filter.riskLow) return false
  if (filter.riskHigh !== null && org.riskScore > filter.riskHigh) return false
  if (!categoryPass(org.industries, filter.industries)) return false
  if (!categoryPass(org.invoiceCurrencies, filter.currencies)) return false
  return true
}

export function invoiceMatches(invoice: MarketInvoice, seller: MarketOrganisation | undefined, filter: MarketFilter) {
  if (!seller) return false
  if (filter.companies !== null) {
    const parties = [invoice.sellerId, invoice.obligorId]
    if (!categoryPass(parties, filter.companies)) return false
  }
  if (!categoryPass([seller.country], filter.regions)) return false
  if (!categoryPass(seller.industries, filter.industries)) return false
  if (!categoryPass([invoice.currency], filter.currencies)) return false
  if (filter.riskLow !== null && invoice.riskScore < filter.riskLow) return false
  if (filter.riskHigh !== null && invoice.riskScore > filter.riskHigh) return false
  return true
}

export function bucketOverlaps(bucket: MarketBucket, filter: MarketFilter) {
  if (bucket.status !== "active") return false
  if (filter.riskLow !== null && bucket.riskHigh < filter.riskLow) return false
  if (filter.riskHigh !== null && bucket.riskLow > filter.riskHigh) return false
  if (filter.industries !== null) {
    if (filter.industries.length === 0) return false
    if (listed(bucket.industries).length > 0 && !overlaps(bucket.industries, filter.industries)) return false
  }
  if (filter.regions !== null && !categoryPass(bucket.countries, filter.regions)) return false
  if (filter.currencies !== null && !categoryPass(bucket.currencies, filter.currencies)) return false
  if (!featuresPass(bucket.featureChoices, filter.features)) return false
  return true
}

export function remainingCapacity(bucket: MarketBucket, portfolioRlusd: number | null) {
  if (bucket.exposureKind === "flat_usd") {
    if (bucket.exposureLimitUsd === null) return null
    return bucket.exposureLimitUsd - bucket.exposureUsedUsd
  }
  if (bucket.exposureKind === "portfolio_percent") {
    if (portfolioRlusd === null || bucket.exposureLimitPercent === null) return null
    return (portfolioRlusd * bucket.exposureLimitPercent) / 100 - bucket.exposureUsedUsd
  }
  return null
}

export function invoiceStats(invoices: MarketInvoice[], rate: number | null, today: string): InvoiceStats {
  const byCurrency = new Map<string, number[]>()
  const tenors: number[] = []
  const risks: number[] = []
  const usdFaces: number[] = []
  let convertible = rate !== null
  for (const invoice of invoices) {
    const currency = invoice.currency.trim().toUpperCase() || invoice.currency
    const faces = byCurrency.get(currency) ?? []
    faces.push(invoice.faceValue)
    byCurrency.set(currency, faces)
    const tenor = tenorDays(today, invoice.dueDate)
    if (tenor !== null) tenors.push(tenor)
    risks.push(invoice.riskScore)
    const usd = rate === null ? null : toRlusd(invoice.faceValue, currency, rate)
    if (usd === null) convertible = false
    else usdFaces.push(usd)
  }
  const face = [...byCurrency.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, values]) => ({
      currency,
      sum: values.reduce((total, value) => total + value, 0),
      average: average(values) ?? 0,
      median: median(values) ?? 0,
    }))
  return {
    count: invoices.length,
    face,
    usd: convertible
      ? {
          sum: roundMoney(usdFaces.reduce((total, value) => total + value, 0)),
          average: average(usdFaces),
          median: median(usdFaces),
        }
      : null,
    averageTenor: average(tenors),
    medianTenor: median(tenors),
    averageRisk: average(risks),
    medianRisk: median(risks),
  }
}

export function productTotals(lines: { product: string; unit: string; amount: number }[]): ProductTotal[] {
  const groups = new Map<string, ProductTotal>()
  for (const line of lines) {
    const product = line.product.trim() || "Product"
    const unit = line.unit.trim() || "unit"
    const key = `${product.toLowerCase()}::${unit.toLowerCase()}`
    const current = groups.get(key) ?? { product, unit, count: 0, amount: 0 }
    current.count += 1
    current.amount += line.amount
    groups.set(key, current)
  }
  return [...groups.values()].sort((left, right) => {
    const product = left.product.localeCompare(right.product)
    if (product !== 0) return product
    return left.unit.localeCompare(right.unit)
  })
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export const OPEN_AUCTION = new Set(["setup_pending", "open", "accepting", "submitted"])

export type SliceStatus = "auction" | "eligible" | "current" | "overdue" | "repaid"

export type SliceRow = {
  id: string
  documentId: string
  sellerId: string
  sellerName: string
  obligorId: string
  obligorName: string
  faceValue: number
  currency: string
  riskScore: number
  dueDate: string
  soldDate: string | null
  usd: number | null
  status: SliceStatus
  sold: boolean
  maturedSold: boolean
  apr: number | null
  discount: number | null
  tenorAtSale: number | null
  remainingTenor: number | null
}

export type RiskBin = { low: number; high: number; amount: number }

export type MonthAmount = { month: string; amount: number }

export type AmountBin = { start: number; end: number; amount: number }

export type DecisionStats = {
  eligibleCount: number
  eligibleFace: number
  skippedEligible: number
  maturedFace: number
  repaidFace: number
  repaidShare: number | null
  overdueFace: number
}

export type OpenBook = {
  count: number
  face: number
  skipped: number
  medianTenor: number | null
  medianRisk: number | null
  currencies: { currency: string; amount: number; count: number }[]
  maturity: MonthAmount[]
  auctionFace: number
  waitingFace: number
}

export type HistoryBook = {
  maturedFace: number
  repaidFace: number
  repaidShare: number | null
  overdueFace: number
  oldestOverdue: number | null
  apr: AmountBin[]
  discount: AmountBin[]
  tenor: AmountBin[]
  soldByMonth: MonthAmount[]
}

export type CompanyRole = "seller" | "obligor" | "both"

export type CompanyRank = {
  id: string
  legalName: string
  role: CompanyRole
  face: number
  share: number | null
  soldFace: number
  maturedFace: number
  repaidFace: number
  repaidShare: number | null
  overdueFace: number
  medianApr: number | null
  medianTenor: number | null
  riskScore: number
  invoiceIds: string[]
}

export type RoleMonth = { month: string; soldFace: number; maturedFace: number; repaidFace: number }

export type FaceSample = { value: number; face: number }

export type RoleSeries = {
  id: string
  invoices: number
  months: RoleMonth[]
  apr: FaceSample[]
  discount: FaceSample[]
  tenor: FaceSample[]
}

export type SharedBin = { start: number; end: number; amount: Record<string, number> }

export type MandateSuggestion = {
  faceMin: number | null
  faceMax: number | null
  tenorMin: number | null
  tenorMax: number | null
  apr: number | null
  currencies: string[]
}

export type SliceOrg = { id: string; legalName: string; riskScore: number }

export type MarketSlice = {
  rows: SliceRow[]
  decision: DecisionStats
  open: OpenBook
  history: HistoryBook
  riskBins: RiskBin[]
  companies: CompanyRank[]
  sellerSeries: RoleSeries[]
  obligorSeries: RoleSeries[]
  suggestion: MandateSuggestion
  clearedLevels: CapacityLevel[]
}

export function windowStart(today: string, span: MarketWindow) {
  if (span === "all") return null
  const days = span === "90" ? 90 : 365
  const start = Date.parse(`${today.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(start)) return null
  return new Date(start - days * 86_400_000).toISOString().slice(0, 10)
}

export function riskBins(rows: { riskScore: number; usd: number | null }[]): RiskBin[] {
  const bins: RiskBin[] = []
  for (let index = 0; index < 10; index += 1) {
    const low = index * 1000
    bins.push({ low, high: index === 9 ? 10000 : low + 999, amount: 0 })
  }
  for (const row of rows) {
    if (row.usd === null || row.usd <= 0 || !Number.isFinite(row.riskScore)) continue
    const score = Math.min(10000, Math.max(0, row.riskScore))
    const index = Math.min(9, Math.floor(score / 1000))
    bins[index].amount += row.usd
  }
  return bins.map((bin) => ({ ...bin, amount: roundMoney(bin.amount) }))
}

export function sharedBins(samples: { id: string; value: number; face: number }[]): SharedBin[] {
  const usable = samples.filter((sample) => sample.face > 0 && Number.isFinite(sample.value))
  if (usable.length === 0) return []
  const min = Math.min(...usable.map((sample) => sample.value))
  const max = Math.max(...usable.map((sample) => sample.value))
  const count = Math.min(6, Math.max(1, Math.ceil(Math.log2(usable.length) + 1)))
  const ids = [...new Set(usable.map((sample) => sample.id))]
  const empty = () => Object.fromEntries(ids.map((id) => [id, 0]))
  if (!(max > min) || count === 1) {
    const amount = empty()
    for (const sample of usable) amount[sample.id] += sample.face
    return [{ start: min, end: max, amount: roundRecord(amount) }]
  }
  const width = (max - min) / count
  const bins = Array.from({ length: count }, (_, index) => ({
    start: min + index * width,
    end: index === count - 1 ? max : min + (index + 1) * width,
    amount: empty(),
  }))
  for (const sample of usable) {
    const index = Math.min(count - 1, Math.max(0, Math.floor((sample.value - min) / width)))
    bins[index].amount[sample.id] += sample.face
  }
  return bins.map((bin) => ({ ...bin, amount: roundRecord(bin.amount) }))
}

export function buildMarketSlice(input: {
  invoices: MarketInvoice[]
  orgs: SliceOrg[]
  openAuctionIds: Set<string>
  bucketApr: Map<string, number>
  rate: number | null
  today: string
  book: MarketBook
  window: MarketWindow
}): MarketSlice {
  const names = new Map(input.orgs.map((org) => [org.id, org.legalName]))
  const risks = new Map(input.orgs.map((org) => [org.id, org.riskScore]))
  const classified = input.invoices.map((invoice) => classifyInvoice(invoice, names, input.openAuctionIds, input.bucketApr, input.rate, input.today))
  const decision = decisionOf(classified)
  const open = openBook(classified)
  const history = historyBook(classified, input.today, input.window)
  const rows = rowsForBook(classified, input.book, input.today, input.window)
  return {
    rows,
    decision,
    open,
    history,
    riskBins: riskBins(rows),
    companies: companyRanks(classified, names, risks),
    sellerSeries: roleSeries(classified, "seller", input.today, input.window),
    obligorSeries: roleSeries(classified, "obligor", input.today, input.window),
    suggestion: mandateSuggestion(classified),
    clearedLevels: capacityLadder(
      classified.flatMap((row) => (row.sold && row.apr !== null && row.usd !== null && row.usd > 0 ? [{ apr: row.apr, amount: row.usd }] : [])),
    ),
  }
}

function roundRecord(amount: Record<string, number>) {
  return Object.fromEntries(Object.entries(amount).map(([id, value]) => [id, roundMoney(value)]))
}

function roundRatio(value: number) {
  return Math.round(value * 10000) / 10000
}

function isSold(invoice: MarketInvoice) {
  return invoice.soldPrice !== null && Number.isFinite(invoice.soldPrice) && DATE.test(invoice.soldDate ?? "")
}

function dueOnOrBefore(due: string, today: string) {
  return DATE.test(due) && due <= today
}

function inDatedWindow(date: string, start: string | null, today: string) {
  if (!DATE.test(date) || date > today) return false
  if (start !== null && date < start) return false
  return true
}

function onOrAfter(date: string, start: string | null) {
  if (!DATE.test(date)) return false
  if (start !== null && date < start) return false
  return true
}

function classifyInvoice(
  invoice: MarketInvoice,
  names: Map<string, string>,
  openAuctionIds: Set<string>,
  bucketApr: Map<string, number>,
  rate: number | null,
  today: string,
): SliceRow {
  const sold = isSold(invoice)
  const soldDate = sold ? invoice.soldDate : null
  const apr =
    sold && invoice.soldPrice !== null && soldDate
      ? saleApr(
          invoice.faceValue,
          invoice.soldPrice,
          soldDate,
          invoice.dueDate,
          invoice.buyerBucketId ? (bucketApr.get(invoice.buyerBucketId) ?? null) : null,
        )
      : null
  const discount = sold && invoice.soldPrice !== null && invoice.faceValue > 0 ? (invoice.faceValue - invoice.soldPrice) / invoice.faceValue : null
  let status: SliceStatus
  if (invoice.repaid) status = "repaid"
  else if (sold) status = DATE.test(invoice.dueDate) && invoice.dueDate < today ? "overdue" : "current"
  else if (openAuctionIds.has(invoice.id)) status = "auction"
  else status = "eligible"
  return {
    id: invoice.id,
    documentId: invoice.documentId,
    sellerId: invoice.sellerId,
    sellerName: names.get(invoice.sellerId) ?? "Company",
    obligorId: invoice.obligorId,
    obligorName: names.get(invoice.obligorId) ?? "Company",
    faceValue: invoice.faceValue,
    currency: invoice.currency.trim().toUpperCase() || invoice.currency,
    riskScore: invoice.riskScore,
    dueDate: invoice.dueDate,
    soldDate,
    usd: faceUsd(invoice.faceValue, invoice.currency, rate),
    status,
    sold,
    maturedSold: sold && dueOnOrBefore(invoice.dueDate, today),
    apr,
    discount,
    tenorAtSale: sold && soldDate ? tenorDays(soldDate, invoice.dueDate) : null,
    remainingTenor: tenorDays(today, invoice.dueDate),
  }
}

function sumUsd(rows: SliceRow[]) {
  return roundMoney(rows.reduce((total, row) => total + (row.usd ?? 0), 0))
}

function shareOf(part: number, whole: number) {
  if (whole <= 0) return null
  return roundRatio(part / whole)
}

function decisionOf(rows: SliceRow[]): DecisionStats {
  const eligible = rows.filter((row) => row.status === "auction" || row.status === "eligible")
  const matured = rows.filter((row) => row.maturedSold)
  const repaid = matured.filter((row) => row.status === "repaid")
  const maturedFace = sumUsd(matured)
  const repaidFace = sumUsd(repaid)
  return {
    eligibleCount: eligible.length,
    eligibleFace: sumUsd(eligible),
    skippedEligible: eligible.filter((row) => row.usd === null).length,
    maturedFace,
    repaidFace,
    repaidShare: shareOf(repaidFace, maturedFace),
    overdueFace: sumUsd(rows.filter((row) => row.status === "overdue")),
  }
}

function openBook(rows: SliceRow[]): OpenBook {
  const eligible = rows.filter((row) => row.status === "auction" || row.status === "eligible")
  const currencies = new Map<string, { amount: number; count: number }>()
  const maturity = new Map<string, number>()
  for (const row of eligible) {
    const currency = currencies.get(row.currency) ?? { amount: 0, count: 0 }
    currency.amount += row.faceValue
    currency.count += 1
    currencies.set(row.currency, currency)
    if (row.usd === null || row.usd <= 0 || !DATE.test(row.dueDate)) continue
    const month = row.dueDate.slice(0, 7)
    maturity.set(month, (maturity.get(month) ?? 0) + row.usd)
  }
  return {
    count: eligible.length,
    face: sumUsd(eligible),
    skipped: eligible.filter((row) => row.usd === null).length,
    medianTenor: median(eligible.flatMap((row) => (row.remainingTenor === null ? [] : [row.remainingTenor]))),
    medianRisk: median(eligible.map((row) => row.riskScore)),
    currencies: [...currencies.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currency, value]) => ({ currency, amount: roundMoney(value.amount), count: value.count })),
    maturity: [...maturity.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([month, amount]) => ({ month, amount: roundMoney(amount) })),
    auctionFace: sumUsd(eligible.filter((row) => row.status === "auction")),
    waitingFace: sumUsd(eligible.filter((row) => row.status === "eligible")),
  }
}

function historyBook(rows: SliceRow[], today: string, span: MarketWindow): HistoryBook {
  const start = windowStart(today, span)
  const matured = rows.filter((row) => row.maturedSold && inDatedWindow(row.dueDate, start, today))
  const overdue = rows.filter((row) => row.status === "overdue" && inDatedWindow(row.dueDate, start, today))
  const ages = overdue.flatMap((row) => (row.remainingTenor !== null && row.remainingTenor < 0 ? [-row.remainingTenor] : []))
  const sold = rows.filter((row) => row.sold && row.soldDate !== null && onOrAfter(row.soldDate, start) && row.usd !== null && row.usd > 0)
  const maturedFace = sumUsd(matured)
  const repaidFace = sumUsd(matured.filter((row) => row.status === "repaid"))
  return {
    maturedFace,
    repaidFace,
    repaidShare: shareOf(repaidFace, maturedFace),
    overdueFace: sumUsd(overdue),
    oldestOverdue: ages.length === 0 ? null : Math.max(...ages),
    apr: singleBins(sold.flatMap((row) => (row.apr === null || row.usd === null ? [] : [{ value: row.apr, face: row.usd }]))),
    discount: singleBins(sold.flatMap((row) => (row.discount === null || row.usd === null ? [] : [{ value: row.discount, face: row.usd }]))),
    tenor: singleBins(sold.flatMap((row) => (row.tenorAtSale === null || row.usd === null ? [] : [{ value: row.tenorAtSale, face: row.usd }]))),
    soldByMonth: monthAmounts(sold, (row) => row.soldDate?.slice(0, 7) ?? ""),
  }
}

function singleBins(samples: FaceSample[]): AmountBin[] {
  return sharedBins(samples.map((sample) => ({ id: "all", ...sample }))).map((bin) => ({
    start: bin.start,
    end: bin.end,
    amount: bin.amount.all ?? 0,
  }))
}

function monthAmounts(rows: SliceRow[], monthOf: (row: SliceRow) => string): MonthAmount[] {
  const months = new Map<string, number>()
  for (const row of rows) {
    const month = monthOf(row)
    if (!month || row.usd === null) continue
    months.set(month, (months.get(month) ?? 0) + row.usd)
  }
  return [...months.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, amount]) => ({ month, amount: roundMoney(amount) }))
}

function rowsForBook(rows: SliceRow[], book: MarketBook, today: string, span: MarketWindow) {
  if (book === "all") return rows
  if (book === "open") return rows.filter((row) => row.status === "auction" || row.status === "eligible")
  const start = windowStart(today, span)
  return rows.filter((row) => row.maturedSold && inDatedWindow(row.dueDate, start, today))
}

function companyRanks(rows: SliceRow[], names: Map<string, string>, risks: Map<string, number>): CompanyRank[] {
  const sliceFace = sumUsd(rows)
  const accounts = new Map<string, RankAccount>()
  for (const row of rows) {
    if (row.sellerId === row.obligorId) addRank(accounts, row.sellerId, row, "both")
    else {
      addRank(accounts, row.sellerId, row, "seller")
      addRank(accounts, row.obligorId, row, "obligor")
    }
  }
  return [...accounts.entries()]
    .map(([id, account]) => {
      const face = roundMoney(account.face)
      const maturedFace = roundMoney(account.maturedFace)
      const repaidFace = roundMoney(account.repaidFace)
      const role: CompanyRole = account.seller && account.obligor ? "both" : account.obligor ? "obligor" : "seller"
      return {
        id,
        legalName: names.get(id) ?? "Company",
        role,
        face,
        share: shareOf(face, sliceFace),
        soldFace: roundMoney(account.soldFace),
        maturedFace,
        repaidFace,
        repaidShare: shareOf(repaidFace, maturedFace),
        overdueFace: roundMoney(account.overdueFace),
        medianApr: weightedMedian(account.aprRows),
        medianTenor: weightedMedian(account.tenorRows),
        riskScore: risks.get(id) ?? 0,
        invoiceIds: account.ids,
      }
    })
    .sort((left, right) => (right.share ?? -1) - (left.share ?? -1) || right.face - left.face || left.legalName.localeCompare(right.legalName))
}

type RankAccount = {
  seller: boolean
  obligor: boolean
  seen: Set<string>
  ids: string[]
  face: number
  soldFace: number
  maturedFace: number
  repaidFace: number
  overdueFace: number
  aprRows: { apr: number; amount: number }[]
  tenorRows: { apr: number; amount: number }[]
}

function addRank(accounts: Map<string, RankAccount>, id: string, row: SliceRow, kind: "seller" | "obligor" | "both") {
  const account = accounts.get(id) ?? {
    seller: false,
    obligor: false,
    seen: new Set<string>(),
    ids: [],
    face: 0,
    soldFace: 0,
    maturedFace: 0,
    repaidFace: 0,
    overdueFace: 0,
    aprRows: [],
    tenorRows: [],
  }
  if (kind === "seller" || kind === "both") account.seller = true
  if (kind === "obligor" || kind === "both") account.obligor = true
  accounts.set(id, account)
  if (account.seen.has(row.id)) return
  account.seen.add(row.id)
  account.ids.push(row.id)
  if (row.usd === null) return
  account.face += row.usd
  if (row.sold) account.soldFace += row.usd
  if (row.maturedSold) {
    account.maturedFace += row.usd
    if (row.status === "repaid") account.repaidFace += row.usd
  }
  if (row.status === "overdue") account.overdueFace += row.usd
  if (row.sold && row.apr !== null && row.usd > 0) account.aprRows.push({ apr: row.apr, amount: row.usd })
  if (row.tenorAtSale !== null && row.usd > 0) account.tenorRows.push({ apr: row.tenorAtSale, amount: row.usd })
}

function roleSeries(rows: SliceRow[], role: "seller" | "obligor", today: string, span: MarketWindow): RoleSeries[] {
  const start = windowStart(today, span)
  const grouped = new Map<string, { invoices: number; months: Map<string, RoleMonth>; apr: FaceSample[]; discount: FaceSample[]; tenor: FaceSample[] }>()
  for (const row of rows) {
    const id = role === "seller" ? row.sellerId : row.obligorId
    const series = grouped.get(id) ?? {
      invoices: 0,
      months: new Map<string, RoleMonth>(),
      apr: [] as FaceSample[],
      discount: [] as FaceSample[],
      tenor: [] as FaceSample[],
    }
    series.invoices += 1
    grouped.set(id, series)
    if (row.usd === null || row.usd <= 0) continue
    if (row.sold && row.soldDate && onOrAfter(row.soldDate, start)) {
      const month = monthBucket(series.months, row.soldDate.slice(0, 7))
      month.soldFace += row.usd
      if (row.apr !== null) series.apr.push({ value: row.apr, face: row.usd })
      if (row.discount !== null) series.discount.push({ value: row.discount, face: row.usd })
      if (row.tenorAtSale !== null) series.tenor.push({ value: row.tenorAtSale, face: row.usd })
    }
    if (row.maturedSold && inDatedWindow(row.dueDate, start, today)) {
      const month = monthBucket(series.months, row.dueDate.slice(0, 7))
      month.maturedFace += row.usd
      if (row.status === "repaid") month.repaidFace += row.usd
    }
  }
  return [...grouped.entries()].map(([id, series]) => ({
    id,
    invoices: series.invoices,
    months: [...series.months.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, month]) => ({
        month: month.month,
        soldFace: roundMoney(month.soldFace),
        maturedFace: roundMoney(month.maturedFace),
        repaidFace: roundMoney(month.repaidFace),
      })),
    apr: series.apr,
    discount: series.discount,
    tenor: series.tenor,
  }))
}

function monthBucket(months: Map<string, RoleMonth>, month: string) {
  const current = months.get(month) ?? { month, soldFace: 0, maturedFace: 0, repaidFace: 0 }
  months.set(month, current)
  return current
}

function mandateSuggestion(rows: SliceRow[]): MandateSuggestion {
  const eligible = rows.filter((row) => row.status === "auction" || row.status === "eligible")
  const faces = eligible.map((row) => row.faceValue).filter((value) => Number.isFinite(value) && value > 0)
  const tenors = eligible.flatMap((row) => (row.remainingTenor !== null && row.remainingTenor >= 1 ? [row.remainingTenor] : []))
  const sold = rows.flatMap((row) => (row.sold && row.apr !== null && row.usd !== null && row.usd > 0 ? [{ apr: row.apr, amount: row.usd }] : []))
  const apr = weightedMedian(sold)
  return {
    faceMin: faces.length === 0 ? null : roundMoney(Math.min(...faces)),
    faceMax: faces.length === 0 ? null : roundMoney(Math.max(...faces)),
    tenorMin: tenors.length === 0 ? null : Math.min(...tenors),
    tenorMax: tenors.length === 0 ? null : Math.max(...tenors),
    apr: apr === null ? null : Math.round(apr * 10000) / 10000,
    currencies: [...new Set(eligible.map((row) => row.currency).filter(Boolean))].sort(),
  }
}
