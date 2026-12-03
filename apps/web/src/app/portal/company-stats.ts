import { roundMoney, toRlusd } from "../sandbox/settle"
import {
  average,
  median,
  productTotals,
  saleApr,
  tenorDays,
  weightedAverage,
  weightedMedian,
  type ProductTotal,
} from "./market-stats"

const OPEN_ROUND = new Set(["setup_pending", "open", "accepting", "submitted"])
const DATE = /^\d{4}-\d{2}-\d{2}$/

export type CompanyStatsInvoice = {
  id: string
  sellerId: string
  obligorId: string
  buyerOrganisationId: string | null
  faceValue: number
  currency: string
  riskScore: number
  originationDate: string
  dueDate: string
  createdAt: string
  soldPrice: number | null
  soldDate: string | null
  repaid: boolean
  repaidDate: string | null
  repaymentAmount: number
  buyerBucketId: string | null
}

export type CompanyStatsRound = {
  id: string
  invoiceId: string
  status: string
  createdAt: string
  updatedAt: string
}

export type CompanyStatsInvitation = {
  roundId: string
  state: string
}

export type CompanyStatsOffer = {
  roundId: string
  apr: number
}

export type CompanyStatsLine = {
  invoiceId: string
  product: string
  unit: string
  amount: number
}

export type CompanyStatsInput = {
  organisationId: string
  invoices: CompanyStatsInvoice[]
  rounds: CompanyStatsRound[]
  invitations: CompanyStatsInvitation[]
  offers: CompanyStatsOffer[]
  lines: CompanyStatsLine[]
  bucketAprs: { id: string; apr: number }[]
  names: { id: string; name: string }[]
  today: string
  usdRate: number | null
}

export type CountFace = { count: number; face: number }

export type NamedFace = { name: string; face: number }

export type MonthSeries = { key: string; label: string }

export type MonthStack = {
  series: MonthSeries[]
  months: { month: string; values: Record<string, number> }[]
}

export type BookPartition = {
  repaid: CountFace
  /** Repaid invoices that were sold on the platform. Face value, not sale price. */
  soldRepaid: CountFace
  soldOverdue: CountFace
  soldCurrent: CountFace
  openAuction: CountFace
  neverSold: CountFace
}

export type RoundCounts = { settled: number; failed: number; other: number }

export type DayPair = { average: number | null; median: number | null }

export type DaySample = { days: number; face: number }

export type DaySpread = DayPair & { samples: DaySample[] }

export type Spread = {
  weightedAverage: number | null
  weightedMedian: number | null
  min: number | null
  max: number | null
}

export type ClearedSale = { discount: number; apr: number | null; face: number }

export type RiskSample = { score: number; face: number }

export type RateBin = { start: number; end: number; face: number }

export type VolumePoint = {
  date: string
  face: number
  /** Seller: proceeds that day. Customer: face sold that day. */
  second: number
}

export type IssuedSoldPoint = { date: string; issued: number; sold: number; proceeds: number }

export type BoughtRepaidPoint = { date: string; bought: number; repaid: number }

export type AmountPoint = { date: string; amount: number }

export type VintageMonth = {
  month: string
  originated: number
  sold: number
  repaymentRate: number | null
}

export type RoleKind = "seller" | "buyer" | "obligor"

export type RoleBook = {
  kind: RoleKind
  empty: boolean
  skipped: number
  originated: CountFace
  sold: CountFace & { proceeds: number; discount: number }
  auctionInvoiceShare: number | null
  auctionSettledShare: number | null
  book: {
    neverSold: CountFace
    openRound: CountFace
    soldUnpaid: CountFace
    repaid: CountFace
    overdue: CountFace
  }
  partition: BookPartition
  repayment: {
    matured: number
    repaidShare: number | null
    early: number
    onTime: number
    late: number
    days: DayPair
    oldestOverdue: number | null
  }
  discount: Spread
  apr: Spread
  clearedSales: ClearedSale[]
  risk: { min: number | null; average: number | null; median: number | null; max: number | null }
  /** Sold invoices only. Face is USD, so an unconvertible currency is left out. */
  riskSamples: RiskSample[]
  tenor: { contractual: DaySpread; atSale: DaySpread; remaining: DaySpread }
  concentration: {
    counterparties: number
    largestName: string | null
    largestShare: number | null
    parties: NamedFace[]
    currencies: { currency: string; face: number }[]
    products: ProductTotal[]
    byMonth: {
      parties: MonthStack
      sellers: MonthStack
      obligors: MonthStack
      currencies: MonthStack
      products: MonthStack
    }
  }
  auction: {
    invited: number
    declined: number
    ignored: number
    rounds: RoundCounts
    bidsPerSettledRound: number | null
    bidAprMin: number | null
    bidAprMax: number | null
    failedShare: number | null
    daysToSettle: DayPair
  }
  speed: { originationToSale: DaySpread; issuedToAuction: DaySpread; unsoldAge: DaySpread }
  vintage: VintageMonth[]
  volume: VolumePoint[]
  issuedSold: IssuedSoldPoint[]
  boughtRepaid: BoughtRepaidPoint[]
  repayments: AmountPoint[]
}

export type CompanyBooks = { seller: RoleBook; buyer: RoleBook; obligor: RoleBook }

export type CompanyBooksData = CompanyBooks & {
  source: CompanyStatsInput
  legalName: string
  companyId: string
  country: string
  description: string
  industries: string[]
  invoiceCurrencies: string[]
  riskScore: number
}

type Working = {
  invoice: CompanyStatsInvoice
  faceUsd: number | null
  proceedsUsd: number | null
  repaymentUsd: number | null
  sold: boolean
}

export type SellerLens = {
  obligorIds: string[]
  currencies: string[]
  products: string[]
}

export type RoleLens = {
  sellerIds: string[]
  obligorIds: string[]
  currencies: string[]
  products: string[]
}

export function productKey(product: string) {
  return (product.trim() || "Product").toLowerCase()
}

function currencyCode(currency: string) {
  return currency.trim().toUpperCase() || currency
}

export function applySellerLens(input: CompanyStatsInput, lens: SellerLens): CompanyStatsInput {
  return applyRoleLens(input, "seller", { sellerIds: [], obligorIds: lens.obligorIds, currencies: lens.currencies, products: lens.products })
}

export function applyRoleLens(input: CompanyStatsInput, role: RoleKind, lens: RoleLens): CompanyStatsInput {
  if (lens.sellerIds.length === 0 && lens.obligorIds.length === 0 && lens.currencies.length === 0 && lens.products.length === 0) return input
  const sellers = new Set(lens.sellerIds)
  const obligors = new Set(lens.obligorIds)
  const currencies = new Set(lens.currencies.map(currencyCode))
  const products = new Set(lens.products)
  const linesByInvoice = new Map<string, CompanyStatsLine[]>()
  for (const line of input.lines) {
    const list = linesByInvoice.get(line.invoiceId) ?? []
    list.push(line)
    linesByInvoice.set(line.invoiceId, list)
  }
  return {
    ...input,
    invoices: input.invoices.filter((invoice) => {
      if (!inRole(invoice, role, input.organisationId)) return true
      if (sellers.size > 0 && !sellers.has(invoice.sellerId)) return false
      if (obligors.size > 0 && !obligors.has(invoice.obligorId)) return false
      if (currencies.size > 0 && !currencies.has(currencyCode(invoice.currency))) return false
      if (products.size === 0) return true
      return (linesByInvoice.get(invoice.id) ?? []).some((line) => products.has(productKey(line.product)))
    }),
  }
}

function inRole(invoice: CompanyStatsInvoice, role: RoleKind, organisationId: string) {
  if (role === "seller") return invoice.sellerId === organisationId
  if (role === "buyer") return invoice.buyerOrganisationId === organisationId
  return invoice.obligorId === organisationId
}

export type LensOption = { id: string; label: string }

export type RoleLensGroup = "seller" | "obligor" | "currency" | "product"

export function roleLensCatalog(input: CompanyStatsInput, role: RoleKind) {
  const invoices = input.invoices.filter((invoice) => inRole(invoice, role, input.organisationId))
  const names = new Map(input.names.map((row) => [row.id, row.name]))
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id))
  const products = new Map<string, string>()
  for (const line of input.lines) {
    if (!invoiceIds.has(line.invoiceId)) continue
    const id = productKey(line.product)
    if (!products.has(id)) products.set(id, line.product.trim() || "Product")
  }
  return {
    sellers: namedOptions(invoices.map((invoice) => invoice.sellerId), names),
    obligors: namedOptions(invoices.map((invoice) => invoice.obligorId), names),
    currencies: [...new Set(invoices.map((invoice) => currencyCode(invoice.currency)))]
      .filter(Boolean)
      .map((id) => ({ id, label: id }))
      .sort((left, right) => left.label.localeCompare(right.label)),
    products: [...products.entries()]
      .map(([id, label]) => ({ id, label }))
      .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id)),
  }
}

function namedOptions(ids: string[], names: Map<string, string>): LensOption[] {
  return [...new Set(ids)]
    .map((id) => ({ id, label: names.get(id) || "Company" }))
    .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id))
}

export function roleLensIds(input: CompanyStatsInput, role: RoleKind, group: RoleLensGroup) {
  const invoices = input.invoices.filter((invoice) => inRole(invoice, role, input.organisationId))
  if (group === "seller") return new Set(invoices.map((invoice) => invoice.sellerId))
  if (group === "obligor") return new Set(invoices.map((invoice) => invoice.obligorId))
  if (group === "currency") return new Set(invoices.map((invoice) => currencyCode(invoice.currency)))
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id))
  return new Set(input.lines.filter((line) => invoiceIds.has(line.invoiceId)).map((line) => productKey(line.product)))
}

export function companyBookStats(input: CompanyStatsInput): CompanyBooks {
  const bucketApr = new Map(input.bucketAprs.map((row) => [row.id, row.apr]))
  const names = new Map(input.names.map((row) => [row.id, row.name]))
  return {
    seller: roleBook("seller", input, bucketApr, names),
    buyer: roleBook("buyer", input, bucketApr, names),
    obligor: roleBook("obligor", input, bucketApr, names),
  }
}

/** Every invoice in the input, drawn with the seller graphs. A role book keeps one organisation. */
export function accumulatedBook(input: CompanyStatsInput): RoleBook {
  const bucketApr = new Map(input.bucketAprs.map((row) => [row.id, row.apr]))
  const names = new Map(input.names.map((row) => [row.id, row.name]))
  return bookFor("seller", input.invoices, input, bucketApr, names)
}

function roleBook(
  kind: RoleKind,
  input: CompanyStatsInput,
  bucketApr: Map<string, number>,
  names: Map<string, string>,
): RoleBook {
  return bookFor(
    kind,
    input.invoices.filter((invoice) => inRole(invoice, kind, input.organisationId)),
    input,
    bucketApr,
    names,
  )
}

function bookFor(
  kind: RoleKind,
  invoices: CompanyStatsInvoice[],
  input: CompanyStatsInput,
  bucketApr: Map<string, number>,
  names: Map<string, string>,
): RoleBook {
  const ids = new Set(invoices.map((invoice) => invoice.id))
  const rounds = input.rounds.filter((round) => ids.has(round.invoiceId))
  const roundIds = new Set(rounds.map((round) => round.id))
  const invitations = input.invitations.filter((invitation) => roundIds.has(invitation.roundId))
  const offers = input.offers.filter((offer) => roundIds.has(offer.roundId))
  const lines = input.lines.filter((line) => ids.has(line.invoiceId))
  const rows = invoices.map((invoice) => workingRow(invoice, input.usdRate))
  const today = input.today.slice(0, 10)
  const openIds = new Set(rounds.filter((round) => OPEN_ROUND.has(round.status)).map((round) => round.invoiceId))
  const roundsByInvoice = new Map<string, CompanyStatsRound[]>()
  for (const round of rounds) {
    const list = roundsByInvoice.get(round.invoiceId) ?? []
    list.push(round)
    roundsByInvoice.set(round.invoiceId, list)
  }

  const skipped = rows.filter((row) => row.faceUsd === null).length
  const soldRows = rows.filter((row) => row.sold)
  const repaidRows = rows.filter((row) => row.invoice.repaid)
  const matured = rows.filter((row) => isOnOrBefore(row.invoice.dueDate, today))
  const overdue = rows.filter((row) => !row.invoice.repaid && isBefore(row.invoice.dueDate, today))
  const repaymentDays = matured
    .map((row) => (row.invoice.repaid && DATE.test(row.invoice.repaidDate ?? "") ? tenorDays(row.invoice.dueDate, row.invoice.repaidDate ?? "") : null))
    .filter((days): days is number => days !== null)
  const discountRows = soldRows.flatMap((row) => {
    const face = row.invoice.faceValue
    const price = row.invoice.soldPrice
    const weight = row.faceUsd
    if (price === null || weight === null || face <= 0) return []
    return [{ value: (face - price) / face, weight }]
  })
  const aprRows = soldRows.flatMap((row) => {
    const price = row.invoice.soldPrice
    const soldDate = row.invoice.soldDate
    const weight = row.faceUsd
    if (price === null || !soldDate || weight === null) return []
    const apr = saleApr(row.invoice.faceValue, price, soldDate, row.invoice.dueDate, bucketApr.get(row.invoice.buyerBucketId ?? "") ?? null)
    if (apr === null) return []
    return [{ value: apr, weight }]
  })
  const bidAprs = offers.map((offer) => offer.apr).filter((apr) => Number.isFinite(apr))
  const settled = rounds.filter((round) => round.status === "settled")
  const settledIds = new Set(settled.map((round) => round.id))
  const settledBids = offers.filter((offer) => settledIds.has(offer.roundId)).length
  const settleDays = settled
    .map((round) => tenorDays(round.createdAt, round.updatedAt))
    .filter((days): days is number => days !== null)
  const saleDays = soldRows.map((row) =>
    measured(row, row.invoice.soldDate ? tenorDays(row.invoice.originationDate, row.invoice.soldDate) : null),
  )
  const auctionDays = rows.map((row) =>
    measured(row, firstRoundDay(roundsByInvoice.get(row.invoice.id) ?? [], row.invoice.originationDate)),
  )
  const unsoldDays = rows
    .filter((row) => !row.sold && !row.invoice.repaid)
    .map((row) => measured(row, tenorDays(row.invoice.originationDate, today)))
  const contractual = rows.map((row) => measured(row, tenorDays(row.invoice.originationDate, row.invoice.dueDate)))
  const atSale = soldRows.map((row) =>
    measured(row, row.invoice.soldDate ? tenorDays(row.invoice.soldDate, row.invoice.dueDate) : null),
  )
  const remaining = rows
    .filter((row) => !row.invoice.repaid)
    .map((row) => measured(row, tenorDays(today, row.invoice.dueDate)))
  const risks = rows.map((row) => row.invoice.riskScore).filter((score) => Number.isFinite(score))
  const overdueDays = overdue
    .map((row) => tenorDays(row.invoice.dueDate, today))
    .filter((days): days is number => days !== null && days > 0)
  // A later round does not count the invoice again.
  const auctioned = rows.filter((row) => (roundsByInvoice.get(row.invoice.id) ?? []).length > 0).length
  const counterpartyId = (row: Working) => (kind === "obligor" ? row.invoice.sellerId : row.invoice.obligorId)

  return {
    kind,
    empty: rows.length === 0,
    skipped,
    originated: countFace(rows),
    sold: {
      ...countFace(soldRows),
      proceeds: roundMoney(sum(soldRows.map((row) => row.proceedsUsd))),
      discount: roundMoney(sum(soldRows.map((row) => (row.faceUsd === null || row.proceedsUsd === null ? null : row.faceUsd - row.proceedsUsd)))),
    },
    auctionInvoiceShare: share(auctioned, rows.length),
    auctionSettledShare: share(settled.length, rounds.length),
    book: {
      neverSold: countFace(rows.filter((row) => !row.sold)),
      openRound: countFace(rows.filter((row) => openIds.has(row.invoice.id))),
      soldUnpaid: countFace(soldRows.filter((row) => !row.invoice.repaid)),
      repaid: countFace(repaidRows),
      overdue: countFace(overdue),
    },
    partition: bookPartition(rows, openIds, today),
    repayment: {
      matured: matured.length,
      repaidShare: share(matured.filter((row) => row.invoice.repaid).length, matured.length),
      early: repaymentDays.filter((days) => days < 0).length,
      onTime: repaymentDays.filter((days) => days === 0).length,
      late: repaymentDays.filter((days) => days > 0).length,
      days: pair(repaymentDays),
      oldestOverdue: overdueDays.length === 0 ? null : Math.max(...overdueDays),
    },
    discount: spread(discountRows),
    apr: spread(aprRows),
    clearedSales: clearedSales(soldRows, bucketApr),
    risk: {
      min: risks.length === 0 ? null : Math.min(...risks),
      average: average(risks),
      median: median(risks),
      max: risks.length === 0 ? null : Math.max(...risks),
    },
    riskSamples: boughtRisk(soldRows),
    tenor: { contractual: daySpread(contractual), atSale: daySpread(atSale), remaining: daySpread(remaining) },
    concentration: concentration(rows, counterpartyId, names, lines),
    auction: {
      invited: invitations.filter((invitation) => invitation.state === "invited").length,
      declined: invitations.filter((invitation) => invitation.state === "declined").length,
      ignored: invitations.filter((invitation) => invitation.state === "ignored").length,
      rounds: roundCounts(rounds),
      bidsPerSettledRound: settled.length === 0 ? null : settledBids / settled.length,
      bidAprMin: bidAprs.length === 0 ? null : Math.min(...bidAprs),
      bidAprMax: bidAprs.length === 0 ? null : Math.max(...bidAprs),
      failedShare: share(rounds.filter((round) => round.status === "expired" || round.status === "failed").length, rounds.length),
      daysToSettle: pair(settleDays),
    },
    speed: { originationToSale: daySpread(saleDays), issuedToAuction: daySpread(auctionDays), unsoldAge: daySpread(unsoldDays) },
    vintage: vintage(rows, today),
    volume: kind === "seller" ? sellerVolume(rows, today) : customerVolume(rows, today),
    issuedSold: issuedSoldSeries(rows, today),
    boughtRepaid: kind === "buyer" ? boughtRepaidSeries(rows, today) : [],
    repayments: repaymentSeries(rows, today),
  }
}

function workingRow(invoice: CompanyStatsInvoice, rate: number | null): Working {
  const sold = DATE.test(invoice.soldDate ?? "") && invoice.soldPrice !== null && Number.isFinite(invoice.soldPrice)
  const faceUsd = amountUsd(invoice.faceValue, invoice.currency, rate)
  return {
    invoice,
    faceUsd,
    proceedsUsd: sold && invoice.soldPrice !== null ? amountUsd(invoice.soldPrice, invoice.currency, rate) : null,
    repaymentUsd:
      invoice.repaid && DATE.test(invoice.repaidDate ?? "") ? amountUsd(invoice.repaymentAmount, invoice.currency, rate) : null,
    sold,
  }
}

function amountUsd(amount: number, currency: string, rate: number | null) {
  const code = currency.trim().toUpperCase()
  if (code === "USD" || code === "RLUSD") return roundMoney(amount)
  if (rate === null) return null
  return toRlusd(amount, currency, rate)
}

function bookPartition(rows: Working[], openIds: Set<string>, today: string): BookPartition {
  const repaid = rows.filter((row) => row.invoice.repaid)
  const soldRepaid = repaid.filter((row) => row.sold)
  const soldOverdue = rows.filter((row) => row.sold && !row.invoice.repaid && isBefore(row.invoice.dueDate, today))
  const soldCurrent = rows.filter((row) => row.sold && !row.invoice.repaid && !isBefore(row.invoice.dueDate, today))
  const openAuction = rows.filter((row) => !row.sold && !row.invoice.repaid && openIds.has(row.invoice.id))
  const neverSold = rows.filter((row) => !row.sold && !row.invoice.repaid && !openIds.has(row.invoice.id))
  return {
    repaid: countFace(repaid),
    soldRepaid: countFace(soldRepaid),
    soldOverdue: countFace(soldOverdue),
    soldCurrent: countFace(soldCurrent),
    openAuction: countFace(openAuction),
    neverSold: countFace(neverSold),
  }
}

function roundCounts(rounds: CompanyStatsRound[]): RoundCounts {
  const failed = rounds.filter((round) => round.status === "expired" || round.status === "failed").length
  const settled = rounds.filter((round) => round.status === "settled").length
  return { settled, failed, other: rounds.length - settled - failed }
}

function countFace(rows: Working[]): CountFace {
  return { count: rows.length, face: roundMoney(sum(rows.map((row) => row.faceUsd))) }
}

function sum(values: (number | null)[]) {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0)
}

function share(part: number, whole: number) {
  if (whole <= 0) return null
  return part / whole
}

function pair(values: number[]): DayPair {
  return { average: average(values), median: median(values) }
}

function measured(row: Working, days: number | null) {
  return { days, face: row.faceUsd }
}

function daySpread(rows: { days: number | null; face: number | null }[]): DaySpread {
  const values = rows.flatMap((row) => (row.days === null ? [] : [row.days]))
  const samples = rows.flatMap((row) =>
    row.days !== null && row.face !== null && row.face > 0 ? [{ days: row.days, face: row.face }] : [],
  )
  return { average: average(values), median: median(values), samples }
}

function spread(rows: { value: number; weight: number }[]): Spread {
  const usable = rows.filter((row) => row.weight > 0 && Number.isFinite(row.value))
  if (usable.length === 0) return { weightedAverage: null, weightedMedian: null, min: null, max: null }
  const weighted = usable.map((row) => ({ apr: row.value, amount: row.weight }))
  const values = usable.map((row) => row.value)
  return {
    weightedAverage: weightedAverage(weighted),
    weightedMedian: weightedMedian(weighted),
    min: Math.min(...values),
    max: Math.max(...values),
  }
}

function boughtRisk(rows: Working[]): RiskSample[] {
  return rows.flatMap((row) => {
    if (row.faceUsd === null || row.faceUsd <= 0 || !Number.isFinite(row.invoice.riskScore)) return []
    return [{ score: row.invoice.riskScore, face: row.faceUsd }]
  })
}

function clearedSales(rows: Working[], bucketApr: Map<string, number>): ClearedSale[] {
  return rows.flatMap((row) => {
    if (!row.sold || row.faceUsd === null || row.faceUsd <= 0) return []
    const face = row.invoice.faceValue
    const price = row.invoice.soldPrice
    const soldDate = row.invoice.soldDate
    if (price === null || !soldDate || face <= 0) return []
    return [{
      discount: (face - price) / face,
      apr: saleApr(face, price, soldDate, row.invoice.dueDate, bucketApr.get(row.invoice.buyerBucketId ?? "") ?? null),
      face: row.faceUsd,
    }]
  })
}

export function rateHistogram(samples: { rate: number; face: number }[]): RateBin[] {
  const usable = samples.filter((sample) => sample.face > 0 && Number.isFinite(sample.rate))
  if (usable.length === 0) return []
  const min = Math.min(...usable.map((sample) => sample.rate))
  const max = Math.max(...usable.map((sample) => sample.rate))
  const count = Math.min(6, Math.max(1, Math.ceil(Math.log2(usable.length) + 1)))
  const face = roundMoney(usable.reduce((total, sample) => total + sample.face, 0))
  if (!(max > min) || count === 1) return [{ start: min, end: max, face }]
  const width = (max - min) / count
  const bins = Array.from({ length: count }, (_, index) => ({
    start: min + index * width,
    end: index === count - 1 ? max : min + (index + 1) * width,
    face: 0,
  }))
  for (const sample of usable) {
    const index = Math.min(count - 1, Math.max(0, Math.floor((sample.rate - min) / width)))
    bins[index].face += sample.face
  }
  return bins.map((bin) => ({ ...bin, face: roundMoney(bin.face) }))
}

function concentration(
  rows: Working[],
  counterpartyId: (row: Working) => string,
  names: Map<string, string>,
  lines: CompanyStatsLine[],
): RoleBook["concentration"] {
  const face = new Map<string, number>()
  for (const row of rows) {
    if (row.faceUsd === null) continue
    const id = counterpartyId(row)
    face.set(id, (face.get(id) ?? 0) + row.faceUsd)
  }
  const total = [...face.values()].reduce((sumFace, value) => sumFace + value, 0)
  const ranked = [...face.entries()].sort((left, right) => right[1] - left[1] || (names.get(left[0]) ?? "").localeCompare(names.get(right[0]) ?? ""))
  const largest = ranked[0]
  const currencies = new Map<string, number>()
  for (const row of rows) {
    const code = row.invoice.currency.trim().toUpperCase() || row.invoice.currency
    currencies.set(code, (currencies.get(code) ?? 0) + row.invoice.faceValue)
  }
  const issued = new Map(rows.map((row) => [row.invoice.id, issuedMonth(row.invoice.originationDate)]))
  const parties = ranked.map(([id, amount]) => ({ name: names.get(id) || "Company", face: roundMoney(amount) }))
  const currencyRows = [...currencies.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amount]) => ({ currency, face: roundMoney(amount) }))
  return {
    counterparties: new Set(rows.map(counterpartyId)).size,
    largestName: largest ? names.get(largest[0]) || "Company" : null,
    largestShare: largest && total > 0 ? largest[1] / total : null,
    parties: parties.map(({ name, face }) => ({ name, face })),
    currencies: currencyRows,
    products: productTotals(lines),
    byMonth: {
      parties: partyMonth(rows, counterpartyId, names),
      sellers: partyMonth(rows, (row) => row.invoice.sellerId, names),
      obligors: partyMonth(rows, (row) => row.invoice.obligorId, names),
      currencies: monthStack(
        rows.flatMap((row) => {
          const month = issuedMonth(row.invoice.originationDate)
          if (!month) return []
          const currency = row.invoice.currency.trim().toUpperCase() || row.invoice.currency
          return [{ key: currency, label: currency, month, amount: row.invoice.faceValue }]
        }),
      ),
      products: monthStack(
        lines.flatMap((line) => {
          const month = issued.get(line.invoiceId) ?? null
          if (!month || !(line.amount > 0)) return []
          const product = line.product.trim() || "Product"
          return [{ key: productKey(product), label: product, month, amount: line.amount }]
        }),
      ),
    },
  }
}

// origination_date is when the invoice was issued. created_at is only the upload time.
function issuedMonth(date: string) {
  const month = date.slice(0, 7)
  return /^\d{4}-\d{2}$/.test(month) ? month : null
}

function partyMonth(rows: Working[], idFor: (row: Working) => string, names: Map<string, string>) {
  return monthStack(
    rows.flatMap((row) => {
      const month = issuedMonth(row.invoice.originationDate)
      if (row.faceUsd === null || !month) return []
      const id = idFor(row)
      return [{ key: id, label: names.get(id) || "Company", month, amount: row.faceUsd }]
    }),
  )
}

function monthStack(slices: { key: string; label: string; month: string; amount: number }[]): MonthStack {
  const totals = new Map<string, { label: string; total: number }>()
  const cells = new Map<string, number>()
  const months = new Set<string>()
  for (const slice of slices) {
    if (!(slice.amount > 0)) continue
    months.add(slice.month)
    const current = totals.get(slice.key) ?? { label: slice.label, total: 0 }
    current.total += slice.amount
    totals.set(slice.key, current)
    const cell = `${slice.month}\0${slice.key}`
    cells.set(cell, (cells.get(cell) ?? 0) + slice.amount)
  }
  const series = [...totals.entries()]
    .sort((left, right) => right[1].total - left[1].total || left[1].label.localeCompare(right[1].label))
    .map(([key, value]) => ({ key, label: value.label }))
  return {
    series,
    months: [...months].sort().map((month) => ({
      month,
      values: Object.fromEntries(series.map((item) => [item.key, roundMoney(cells.get(`${month}\0${item.key}`) ?? 0)])),
    })),
  }
}

function vintage(rows: Working[], today: string): VintageMonth[] {
  const months = new Map<string, Working[]>()
  for (const row of rows) {
    const month = row.invoice.originationDate.slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(month)) continue
    const list = months.get(month) ?? []
    list.push(row)
    months.set(month, list)
  }
  return [...months.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, group]) => {
      const due = group.filter((row) => isOnOrBefore(row.invoice.dueDate, today))
      return {
        month,
        originated: roundMoney(sum(group.map((row) => row.faceUsd))),
        sold: roundMoney(sum(group.filter((row) => row.sold).map((row) => row.faceUsd))),
        repaymentRate: share(due.filter((row) => row.invoice.repaid).length, due.length),
      }
    })
}

function sellerVolume(rows: Working[], today: string): VolumePoint[] {
  const days = new Map<string, { face: number; second: number }>()
  for (const row of rows) {
    if (!row.sold || !row.invoice.soldDate || row.faceUsd === null || row.proceedsUsd === null) continue
    addDay(days, row.invoice.soldDate, row.faceUsd, row.proceedsUsd)
  }
  return fillVolume(days, today)
}

function issuedSoldSeries(rows: Working[], today: string): IssuedSoldPoint[] {
  const days = new Map<string, { issued: number; sold: number; proceeds: number }>()
  for (const row of rows) {
    if (row.faceUsd === null) continue
    addIssuedSold(days, row.invoice.originationDate, row.faceUsd, 0, 0)
    if (row.sold && row.invoice.soldDate && row.proceedsUsd !== null) {
      addIssuedSold(days, row.invoice.soldDate, 0, row.faceUsd, row.proceedsUsd)
    }
  }
  if (days.size === 0) return []
  const dates = [...days.keys()].sort((left, right) => left.localeCompare(right))
  const start = dates[0]
  if (!start) return []
  return eachDay(start, later(today, dates[dates.length - 1] ?? start)).map((date) => {
    const point = days.get(date)
    return {
      date,
      issued: roundMoney(point?.issued ?? 0),
      sold: roundMoney(point?.sold ?? 0),
      proceeds: roundMoney(point?.proceeds ?? 0),
    }
  })
}

function boughtRepaidSeries(rows: Working[], today: string): BoughtRepaidPoint[] {
  const days = new Map<string, { bought: number; repaid: number }>()
  for (const row of rows) {
    if (row.faceUsd === null) continue
    const soldDate = row.invoice.soldDate ?? ""
    if (DATE.test(soldDate)) addBoughtRepaid(days, soldDate, row.faceUsd, 0)
    const repaidDate = row.invoice.repaidDate ?? ""
    if (row.invoice.repaid && DATE.test(repaidDate)) addBoughtRepaid(days, repaidDate, 0, row.faceUsd)
  }
  if (days.size === 0) return []
  const dates = [...days.keys()].sort((left, right) => left.localeCompare(right))
  const start = dates[0]
  if (!start) return []
  return eachDay(start, later(today, dates[dates.length - 1] ?? start)).map((date) => {
    const point = days.get(date)
    return {
      date,
      bought: roundMoney(point?.bought ?? 0),
      repaid: roundMoney(point?.repaid ?? 0),
    }
  })
}

function addBoughtRepaid(days: Map<string, { bought: number; repaid: number }>, date: string, bought: number, repaid: number) {
  const key = date.slice(0, 10)
  if (!DATE.test(key)) return
  const current = days.get(key) ?? { bought: 0, repaid: 0 }
  current.bought += bought
  current.repaid += repaid
  days.set(key, current)
}

function customerVolume(rows: Working[], today: string): VolumePoint[] {
  const days = new Map<string, { face: number; second: number }>()
  for (const row of rows) {
    if (row.faceUsd === null) continue
    addDay(days, row.invoice.originationDate, row.faceUsd, 0)
    if (row.sold && row.invoice.soldDate) addDay(days, row.invoice.soldDate, 0, row.faceUsd)
  }
  return fillVolume(days, today)
}

function repaymentSeries(rows: Working[], today: string): AmountPoint[] {
  const days = new Map<string, number>()
  for (const row of rows) {
    if (!row.invoice.repaidDate || row.repaymentUsd === null) continue
    const date = row.invoice.repaidDate.slice(0, 10)
    if (!DATE.test(date)) continue
    days.set(date, (days.get(date) ?? 0) + row.repaymentUsd)
  }
  if (days.size === 0) return []
  const dates = [...days.keys()].sort((left, right) => left.localeCompare(right))
  const start = dates[0]
  if (!start) return []
  return eachDay(start, later(today, dates[dates.length - 1] ?? start)).map((date) => ({
    date,
    amount: roundMoney(days.get(date) ?? 0),
  }))
}

function addDay(days: Map<string, { face: number; second: number }>, date: string, face: number, second: number) {
  const key = date.slice(0, 10)
  if (!DATE.test(key)) return
  const current = days.get(key) ?? { face: 0, second: 0 }
  current.face += face
  current.second += second
  days.set(key, current)
}

function addIssuedSold(
  days: Map<string, { issued: number; sold: number; proceeds: number }>,
  date: string,
  issued: number,
  sold: number,
  proceeds: number,
) {
  const key = date.slice(0, 10)
  if (!DATE.test(key)) return
  const current = days.get(key) ?? { issued: 0, sold: 0, proceeds: 0 }
  current.issued += issued
  current.sold += sold
  current.proceeds += proceeds
  days.set(key, current)
}

function fillVolume(days: Map<string, { face: number; second: number }>, today: string): VolumePoint[] {
  if (days.size === 0) return []
  const dates = [...days.keys()].sort((left, right) => left.localeCompare(right))
  const start = dates[0]
  if (!start) return []
  return eachDay(start, later(today, dates[dates.length - 1] ?? start)).map((date) => {
    const point = days.get(date)
    return { date, face: roundMoney(point?.face ?? 0), second: roundMoney(point?.second ?? 0) }
  })
}

function firstRoundDay(rounds: CompanyStatsRound[], issuedOn: string) {
  const dates = rounds.map((round) => round.createdAt.slice(0, 10)).filter((date) => DATE.test(date)).sort()
  const first = dates[0]
  if (!first) return null
  return tenorDays(issuedOn, first)
}

function isOnOrBefore(date: string, today: string) {
  return DATE.test(date) && date <= today
}

function isBefore(date: string, today: string) {
  return DATE.test(date) && date < today
}

function later(left: string, right: string) {
  return left >= right ? left : right
}

function shiftDate(iso: string, days: number) {
  const start = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(start)) return ""
  return new Date(start + days * 86_400_000).toISOString().slice(0, 10)
}

function eachDay(start: string, end: string) {
  const days: string[] = []
  if (!DATE.test(start) || !DATE.test(end) || start > end) return days
  let cursor = start
  while (cursor <= end && days.length < 20000) {
    days.push(cursor)
    const next = shiftDate(cursor, 1)
    if (!next || next === cursor) break
    cursor = next
  }
  return days
}
