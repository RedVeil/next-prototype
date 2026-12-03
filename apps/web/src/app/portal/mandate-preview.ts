import { roundMoney, toRlusd } from "@/app/sandbox/settle"
import { saleApr, tenorDays, windowStart } from "./market-stats"

export type PreviewWindow = "90" | "365" | "all"

export type PreviewTerms = {
  apr: number
  riskLow: number
  riskHigh: number
  faceMin: number
  faceMax: number
  tenorMin: number | null
  tenorMax: number | null
  industries: string[]
  countries: string[]
  currencies: string[]
  exposureKind: "flat_usd" | "portfolio_percent"
  exposureLimitUsd: number | null
  exposureLimitPercent: number | null
}

export type PreviewInvoice = {
  id: string
  sellerId: string
  sellerName: string
  obligorId: string
  obligorName: string
  sellerIndustries: string[]
  sellerCountry: string
  faceValue: number
  currency: string
  riskScore: number
  dueDate: string
  repaid: boolean
  soldPrice: number | null
  soldDate: string | null
  buyerBucketId: string | null
}

export type PreviewLine = {
  invoiceId: string
  product: string
  unit: string
  amount: number
}

export type CountFace = {
  count: number
  faceUsd: number
  missingUsd: number
}

export type FaceSplit = {
  id: string
  name: string
  count: number
  faceUsd: number
}

export type CurrencySplit = {
  currency: string
  count: number
  face: number
  faceUsd: number
}

export type ProductSplit = {
  product: string
  unit: string
  invoices: number
  amount: number
}

export type MandatePreview = {
  window: PreviewWindow
  paused: boolean
  apr: number
  sold: CountFace
  bought: CountFace
  outcomes: {
    repaid: CountFace
    overdue: CountFace
    current: CountFace
  }
  limitUsd: number | null
  limitPercent: number | null
  limitNote: string | null
  fitCount: number | null
  sellers: FaceSplit[]
  obligors: FaceSplit[]
  currencies: CurrencySplit[]
  products: ProductSplit[]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

function text(formData: FormData, name: string) {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

function list(formData: FormData, name: string) {
  return text(formData, name)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
}

function requiredNumber(formData: FormData, name: string) {
  const value = Number(text(formData, name))
  return Number.isFinite(value) ? value : Number.NaN
}

function optionalWhole(formData: FormData, name: string) {
  const raw = text(formData, name)
  if (!raw) return null
  const value = Number(raw)
  return Number.isInteger(value) ? value : Number.NaN
}

function optionalLimit(formData: FormData, name: string) {
  const raw = text(formData, name)
  if (!raw) return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : Number.NaN
}

export function previewRequest(formData: FormData): { error: string } | { terms: PreviewTerms; window: PreviewWindow; paused: boolean } {
  const window = text(formData, "preview_window")
  const span: PreviewWindow = window === "90" || window === "365" ? window : "all"
  const riskLow = requiredNumber(formData, "risk_low")
  const riskHigh = requiredNumber(formData, "risk_high")
  const faceMin = requiredNumber(formData, "face_min")
  const faceMax = requiredNumber(formData, "face_max")
  const tenorMin = optionalWhole(formData, "tenor_min")
  const tenorMax = optionalWhole(formData, "tenor_max")
  const aprRaw = text(formData, "apr")
  const apr = Number(aprRaw)
  const kind = text(formData, "exposure_kind") || "flat_usd"
  const exposureLimitUsd = optionalLimit(formData, "exposure_limit_usd")
  const exposureLimitPercent = optionalLimit(formData, "exposure_limit_percent")

  if (!aprRaw || !Number.isFinite(apr) || apr < 0) return { error: "Enter an APR of zero or greater." }
  if (!Number.isInteger(riskLow) || !Number.isInteger(riskHigh) || riskLow < 0 || riskHigh > 10000) {
    return { error: "Risk bounds are whole numbers from 0 to 10000." }
  }
  if (riskLow > riskHigh) return { error: "Risk low cannot be above risk high." }
  if (!Number.isFinite(faceMin) || !Number.isFinite(faceMax) || faceMin < 0 || faceMin > faceMax) {
    return { error: "Face value minimum must be zero or greater and no higher than the maximum." }
  }
  if (tenorMin !== null && (Number.isNaN(tenorMin) || tenorMin < 0)) {
    return { error: "Tenor minimum is a whole number of days, or blank." }
  }
  if (tenorMax !== null && (Number.isNaN(tenorMax) || tenorMax < 0)) {
    return { error: "Tenor maximum is a whole number of days, or blank." }
  }
  if (tenorMin !== null && tenorMax !== null && tenorMin > tenorMax) {
    return { error: "Tenor minimum cannot be above tenor maximum." }
  }
  if (kind !== "flat_usd" && kind !== "portfolio_percent") return { error: "Choose a flat USD limit or a percent of portfolio." }
  if (exposureLimitUsd !== null && (Number.isNaN(exposureLimitUsd) || exposureLimitUsd < 0)) {
    return { error: "A flat limit needs a USD amount of zero or greater." }
  }
  if (exposureLimitPercent !== null && (Number.isNaN(exposureLimitPercent) || exposureLimitPercent < 0)) {
    return { error: "A percent limit needs a percent of zero or greater." }
  }

  return {
    paused: text(formData, "status") === "paused",
    window: span,
    terms: {
      apr,
      riskLow,
      riskHigh,
      faceMin,
      faceMax,
      tenorMin,
      tenorMax,
      industries: list(formData, "industries"),
      countries: list(formData, "countries"),
      currencies: list(formData, "currencies"),
      exposureKind: kind,
      exposureLimitUsd,
      exposureLimitPercent,
    },
  }
}

function wanted(values: string[]) {
  return values.map((value) => value.trim().toLowerCase()).filter(Boolean)
}

function termsPass(invoice: PreviewInvoice, terms: PreviewTerms, days: number | null) {
  if (invoice.riskScore < terms.riskLow || invoice.riskScore > terms.riskHigh) return false
  if (invoice.faceValue < terms.faceMin || invoice.faceValue > terms.faceMax) return false
  if (terms.tenorMin !== null || terms.tenorMax !== null) {
    if (days === null) return false
    if (terms.tenorMin !== null && days < terms.tenorMin) return false
    if (terms.tenorMax !== null && days > terms.tenorMax) return false
  }
  const industries = wanted(terms.industries)
  if (industries.length > 0) {
    const shared = invoice.sellerIndustries.some((value) => industries.includes(value.trim().toLowerCase()))
    if (!shared) return false
  }
  const countries = wanted(terms.countries)
  if (countries.length > 0 && !countries.includes(invoice.sellerCountry.trim().toLowerCase())) return false
  const currencies = wanted(terms.currencies)
  if (currencies.length > 0 && !currencies.includes(invoice.currency.trim().toLowerCase())) return false
  return true
}

function inWindow(soldDate: string, start: string | null, today: string) {
  if (!DATE.test(soldDate) || soldDate > today) return false
  if (start !== null && soldDate < start) return false
  return true
}

function faceUsd(face: number, currency: string, rate: number | null) {
  const code = currency.trim().toUpperCase()
  if (code !== "USD" && code !== "RLUSD" && (rate === null || !Number.isFinite(rate) || rate <= 0)) return null
  const usd = toRlusd(face, currency, rate ?? 1)
  return usd === null || !Number.isFinite(usd) ? null : usd
}

function emptyCount(): CountFace {
  return { count: 0, faceUsd: 0, missingUsd: 0 }
}

function addCount(count: CountFace, usd: number | null) {
  count.count += 1
  if (usd === null) count.missingUsd += 1
  else count.faceUsd = roundMoney(count.faceUsd + usd)
}

function faceSplit(rows: { id: string; name: string; usd: number | null }[]) {
  const groups = new Map<string, FaceSplit>()
  for (const row of rows) {
    const name = row.name.trim() || "Company"
    const current = groups.get(row.id) ?? { id: row.id, name, count: 0, faceUsd: 0 }
    current.count += 1
    if (row.usd !== null) current.faceUsd = roundMoney(current.faceUsd + row.usd)
    groups.set(row.id, current)
  }
  return [...groups.values()].sort((left, right) => right.faceUsd - left.faceUsd || left.name.localeCompare(right.name))
}

export function previewMandate(input: {
  terms: PreviewTerms
  invoices: PreviewInvoice[]
  lines: PreviewLine[]
  bucketApr: Map<string, number>
  rate: number | null
  portfolio: number | null
  today: string
  window: PreviewWindow
  paused?: boolean
}): MandatePreview {
  const start = windowStart(input.today, input.window)
  const sold = emptyCount()
  const bought = emptyCount()
  const repaid = emptyCount()
  const overdue = emptyCount()
  const current = emptyCount()
  const won: { invoice: PreviewInvoice; usd: number | null; soldDate: string }[] = []

  for (const invoice of input.invoices) {
    const soldDate = invoice.soldDate?.slice(0, 10) ?? ""
    if (!inWindow(soldDate, start, input.today)) continue
    const usd = faceUsd(invoice.faceValue, invoice.currency, input.rate)
    addCount(sold, usd)
    const days = tenorDays(soldDate, invoice.dueDate)
    if (!termsPass(invoice, input.terms, days)) continue
    if (invoice.soldPrice === null || !Number.isFinite(invoice.soldPrice)) continue
    const bucketApr = invoice.buyerBucketId ? input.bucketApr.get(invoice.buyerBucketId) ?? null : null
    const cleared = saleApr(invoice.faceValue, invoice.soldPrice, soldDate, invoice.dueDate, bucketApr)
    if (cleared === null || !(input.terms.apr < cleared)) continue
    addCount(bought, usd)
    const due = invoice.dueDate.slice(0, 10)
    if (invoice.repaid) addCount(repaid, usd)
    else if (DATE.test(due) && due < input.today) addCount(overdue, usd)
    else addCount(current, usd)
    won.push({ invoice, usd, soldDate })
  }

  const limitUsd = limitOf(input.terms, input.portfolio)
  const limitNote =
    input.terms.exposureKind === "portfolio_percent" && input.terms.exposureLimitPercent !== null && input.portfolio === null
      ? "This investor has no portfolio snapshot, so the limit was not applied."
      : null
  const fitCount = limitUsd === null ? null : fitting(won, limitUsd)

  const boughtIds = new Set(won.map((row) => row.invoice.id))
  const products = productSplit(input.lines.filter((line) => boughtIds.has(line.invoiceId)))

  return {
    window: input.window,
    paused: input.paused === true,
    apr: input.terms.apr,
    sold,
    bought,
    outcomes: { repaid, overdue, current },
    limitUsd,
    limitPercent: input.terms.exposureKind === "portfolio_percent" ? input.terms.exposureLimitPercent : null,
    limitNote,
    fitCount,
    sellers: faceSplit(won.map((row) => ({ id: row.invoice.sellerId, name: row.invoice.sellerName, usd: row.usd }))),
    obligors: faceSplit(won.map((row) => ({ id: row.invoice.obligorId, name: row.invoice.obligorName, usd: row.usd }))),
    currencies: currencySplit(won),
    products,
  }
}

function limitOf(terms: PreviewTerms, portfolio: number | null) {
  if (terms.exposureKind === "portfolio_percent") {
    if (terms.exposureLimitPercent === null || portfolio === null) return null
    return roundMoney((portfolio * terms.exposureLimitPercent) / 100)
  }
  if (terms.exposureLimitUsd === null) return null
  return roundMoney(terms.exposureLimitUsd)
}

function fitting(rows: { usd: number | null; soldDate: string; invoice: PreviewInvoice }[], limit: number) {
  const ordered = [...rows].sort(
    (left, right) => left.soldDate.localeCompare(right.soldDate) || left.invoice.id.localeCompare(right.invoice.id),
  )
  let used = 0
  let fit = 0
  for (const row of ordered) {
    if (row.usd === null) continue
    if (used + row.usd > limit + 1e-6) break
    used = roundMoney(used + row.usd)
    fit += 1
  }
  return fit
}

function currencySplit(rows: { invoice: PreviewInvoice; usd: number | null }[]) {
  const groups = new Map<string, CurrencySplit>()
  for (const row of rows) {
    const currency = row.invoice.currency.trim().toUpperCase() || row.invoice.currency
    const current = groups.get(currency) ?? { currency, count: 0, face: 0, faceUsd: 0 }
    current.count += 1
    current.face = roundMoney(current.face + row.invoice.faceValue)
    if (row.usd !== null) current.faceUsd = roundMoney(current.faceUsd + row.usd)
    groups.set(currency, current)
  }
  return [...groups.values()].sort((left, right) => right.faceUsd - left.faceUsd || left.currency.localeCompare(right.currency))
}

function productSplit(lines: PreviewLine[]) {
  const groups = new Map<string, ProductSplit & { ids: Set<string> }>()
  for (const line of lines) {
    const product = line.product.trim() || "Product"
    const unit = line.unit.trim() || "unit"
    const key = `${product.toLowerCase()}::${unit.toLowerCase()}`
    const current = groups.get(key) ?? { product, unit, invoices: 0, amount: 0, ids: new Set<string>() }
    current.ids.add(line.invoiceId)
    current.invoices = current.ids.size
    if (Number.isFinite(line.amount)) current.amount = roundMoney(current.amount + line.amount)
    groups.set(key, current)
  }
  return [...groups.values()]
    .map(({ product, unit, invoices, amount }) => ({ product, unit, invoices, amount }))
    .sort((left, right) => right.amount - left.amount || left.product.localeCompare(right.product) || left.unit.localeCompare(right.unit))
}
