import assert from "node:assert/strict"
import { previewMandate, previewRequest, type PreviewInvoice, type PreviewTerms, type PreviewWindow } from "./mandate-preview"

const TODAY = "2026-06-01"

function terms(patch: Partial<PreviewTerms> = {}): PreviewTerms {
  return {
    apr: 0.08,
    riskLow: 0,
    riskHigh: 10000,
    faceMin: 0,
    faceMax: 1000000,
    tenorMin: null,
    tenorMax: null,
    industries: [],
    countries: [],
    currencies: [],
    exposureKind: "flat_usd",
    exposureLimitUsd: 100,
    exposureLimitPercent: null,
    ...patch,
  }
}

function invoice(patch: Partial<PreviewInvoice> & Pick<PreviewInvoice, "id">): PreviewInvoice {
  return {
    sellerId: "seller",
    sellerName: "Alpha",
    obligorId: "obligor",
    obligorName: "North",
    sellerIndustries: ["Metals"],
    sellerCountry: "BR",
    faceValue: 60,
    currency: "USD",
    riskScore: 1000,
    dueDate: "2026-12-01",
    repaid: false,
    soldPrice: 50,
    soldDate: "2026-05-01",
    buyerBucketId: null,
    ...patch,
  }
}

const base = {
  lines: [],
  bucketApr: new Map<string, number>(),
  rate: 0.2,
  portfolio: 1000,
  today: TODAY,
  window: "all" as const,
}

function run(
  invoices: PreviewInvoice[],
  patch: Partial<PreviewTerms> = {},
  extra: { window?: PreviewWindow; bucketApr?: Map<string, number>; portfolio?: number | null; rate?: number | null } = {},
) {
  return previewMandate({ ...base, ...extra, invoices, terms: terms(patch) })
}

const empty = run([])
assert.equal(empty.bought.count, 0)
assert.equal(empty.sold.count, 0)
assert.equal(empty.fitCount, 0)
assert.equal(empty.sellers.length, 0)

const won = run([invoice({ id: "won" })])
assert.equal(won.bought.count, 1)
assert.equal(won.sold.count, 1)
assert.equal(won.bought.faceUsd, 60)
assert.equal(won.outcomes.current.count, 1)

const equalApr = run(
  [invoice({ id: "tie", buyerBucketId: "bucket" })],
  { apr: 0.1 },
  { bucketApr: new Map([["bucket", 0.1]]) },
)
assert.equal(equalApr.bought.count, 0)
assert.equal(equalApr.sold.count, 1)

const dearer = run([invoice({ id: "dear", faceValue: 100, soldPrice: 99, dueDate: "2027-05-01" })], { apr: 0.2 })
assert.equal(dearer.bought.count, 0)

const stored = run([invoice({ id: "stored", buyerBucketId: "bucket", soldPrice: 1 })], { apr: 0.08 }, { bucketApr: new Map([["bucket", 0.05]]) })
assert.equal(stored.bought.count, 0)

const risk = run([invoice({ id: "risky", riskScore: 50 })], { riskLow: 100, riskHigh: 200 })
assert.equal(risk.bought.count, 0)
assert.equal(risk.sold.count, 1)

const old = run([invoice({ id: "old", soldDate: "2025-01-01" })], {}, { window: "90" })
assert.equal(old.sold.count, 0)

const tenor = run([invoice({ id: "short", soldDate: "2026-01-01", dueDate: "2026-01-31" })], { tenorMin: 40 })
assert.equal(tenor.bought.count, 0)
const oneDay = run([invoice({ id: "day", soldDate: "2026-01-01", dueDate: "2026-01-02" })], { tenorMin: 1, tenorMax: 1 })
assert.equal(oneDay.bought.count, 1)

const noPrice = run([invoice({ id: "open", soldPrice: null })])
assert.equal(noPrice.sold.count, 1)
assert.equal(noPrice.bought.count, 0)

const zeroTenor = run([invoice({ id: "same", soldDate: "2026-05-01", dueDate: "2026-05-01" })])
assert.equal(zeroTenor.bought.count, 0)

const capped = run([
  invoice({ id: "a", soldDate: "2026-05-01", faceValue: 60 }),
  invoice({ id: "b", soldDate: "2026-05-02", faceValue: 60 }),
  invoice({ id: "c", soldDate: "2026-05-03", faceValue: 10, soldPrice: 8 }),
])
assert.equal(capped.bought.count, 3)
assert.equal(capped.fitCount, 1)
assert.equal(capped.limitUsd, 100)

const percent = run([invoice({ id: "pct", faceValue: 50, soldPrice: 40 })], {
  exposureKind: "portfolio_percent",
  exposureLimitUsd: null,
  exposureLimitPercent: 10,
})
assert.equal(percent.limitUsd, 100)
assert.equal(percent.fitCount, 1)

const noPortfolio = run([invoice({ id: "none" })], {
  exposureKind: "portfolio_percent",
  exposureLimitUsd: null,
  exposureLimitPercent: 10,
}, { portfolio: null })
assert.equal(noPortfolio.limitUsd, null)
assert.equal(noPortfolio.fitCount, null)
assert.equal(noPortfolio.bought.count, 1)

const outcomes = run([
  invoice({ id: "paid", repaid: true, soldDate: "2026-01-01", dueDate: "2026-05-01" }),
  invoice({ id: "late", repaid: false, soldDate: "2026-01-01", dueDate: "2026-05-01" }),
  invoice({ id: "open-due", repaid: false, dueDate: "2026-12-01" }),
])
assert.equal(outcomes.outcomes.repaid.count, 1)
assert.equal(outcomes.outcomes.overdue.count, 1)
assert.equal(outcomes.outcomes.current.count, 1)
assert.equal(outcomes.outcomes.repaid.count + outcomes.outcomes.overdue.count + outcomes.outcomes.current.count, outcomes.bought.count)

const splits = run([
  invoice({ id: "brl", currency: "BRL", faceValue: 100, sellerName: "Alpha", obligorName: "North" }),
  invoice({ id: "usd", currency: "USD", faceValue: 40, soldPrice: 30, sellerName: "Beta", obligorName: "North" }),
])
assert.equal(splits.bought.faceUsd, 60)
assert.equal(splits.sellers.reduce((sum, row) => sum + row.faceUsd, 0), 60)
assert.equal(splits.obligors[0].name, "North")
assert.equal(splits.obligors[0].count, 2)
assert.equal(splits.currencies.find((row) => row.currency === "BRL")?.face, 100)
assert.equal(splits.currencies.find((row) => row.currency === "BRL")?.faceUsd, 20)

const products = previewMandate({
  ...base,
  terms: terms(),
  invoices: [invoice({ id: "lined" })],
  lines: [
    { invoiceId: "lined", product: "Soy", unit: "kg", amount: 5 },
    { invoiceId: "lined", product: "Soy", unit: "kg", amount: 7 },
    { invoiceId: "lined", product: "Corn", unit: "kg", amount: 3 },
    { invoiceId: "other", product: "Soy", unit: "kg", amount: 100 },
  ],
})
assert.equal(products.products.find((row) => row.product === "Soy")?.invoices, 1)
assert.equal(products.products.find((row) => row.product === "Soy")?.amount, 12)
assert.equal(products.products.find((row) => row.product === "Corn")?.invoices, 1)

const foreign = run([invoice({ id: "eur", currency: "EUR", faceValue: 10, soldPrice: 1 })])
assert.equal(foreign.bought.count, 1)
assert.equal(foreign.bought.missingUsd, 1)
assert.equal(foreign.bought.faceUsd, 0)
assert.equal(foreign.fitCount, 0)

const blank = new FormData()
blank.set("apr", "")
assert.equal("error" in previewRequest(blank), true)

const edge = new FormData()
edge.set("apr", "0.1")
edge.set("risk_low", "0")
edge.set("risk_high", "10000")
edge.set("face_min", "0")
edge.set("face_max", "10")
edge.set("exposure_kind", "flat_usd")
const parsed = previewRequest(edge)
assert.equal("error" in parsed, false)

console.log("mandate preview ok")
