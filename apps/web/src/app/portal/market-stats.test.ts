import assert from "node:assert/strict"
import { buildMarketSlice, riskBins, sharedBins, type MarketInvoice, type SliceOrg } from "./market-stats"

const TODAY = "2026-06-01"

const orgs: SliceOrg[] = [
  { id: "alpha", legalName: "Alpha", riskScore: 1200 },
  { id: "beta", legalName: "Beta", riskScore: 800 },
  { id: "acme", legalName: "Acme", riskScore: 400 },
  { id: "north", legalName: "North", riskScore: 200 },
]

function invoice(patch: Partial<MarketInvoice> & Pick<MarketInvoice, "id">): MarketInvoice {
  return {
    documentId: patch.id,
    sellerId: "alpha",
    obligorId: "acme",
    faceValue: 100,
    currency: "USD",
    riskScore: 1000,
    originationDate: "2026-01-01",
    dueDate: "2026-12-01",
    repaid: false,
    soldPrice: null,
    soldDate: null,
    buyerBucketId: null,
    ...patch,
  }
}

function slice(
  invoices: MarketInvoice[],
  patch: { open?: string[]; book?: "open" | "history" | "all"; window?: "90" | "365" | "all"; aprs?: [string, number][] } = {},
) {
  return buildMarketSlice({
    invoices,
    orgs,
    openAuctionIds: new Set(patch.open ?? []),
    bucketApr: new Map(patch.aprs ?? []),
    rate: 5,
    today: TODAY,
    book: patch.book ?? "open",
    window: patch.window ?? "all",
  })
}

const empty = slice([])

assert.equal(empty.decision.eligibleCount, 0)
assert.equal(empty.decision.eligibleFace, 0)
assert.equal(empty.decision.repaidShare, null)
assert.equal(empty.suggestion.faceMin, null)
assert.equal(empty.suggestion.faceMax, null)
assert.equal(empty.suggestion.tenorMin, null)
assert.equal(empty.suggestion.tenorMax, null)
assert.equal(empty.suggestion.apr, null)
assert.equal(empty.companies.length, 0)
assert.deepEqual(sharedBins([]), [])
assert.equal(riskBins([]).length, 10)
assert.equal(riskBins([]).every((bin) => bin.amount === 0), true)

const split = slice(
  [
    invoice({ id: "wait", faceValue: 100, dueDate: "2026-07-01" }),
    invoice({ id: "auction", faceValue: 40, dueDate: "2026-08-01" }),
    invoice({ id: "held", sellerId: "beta", obligorId: "north", faceValue: 5, dueDate: "2026-12-01", soldPrice: 4, soldDate: "2026-05-01", buyerBucketId: "bucket" }),
    invoice({ id: "late", faceValue: 20, dueDate: "2026-05-01", soldPrice: 18, soldDate: "2026-04-01" }),
    invoice({ id: "paid", sellerId: "beta", faceValue: 80, dueDate: "2026-04-01", soldPrice: 70, soldDate: "2026-03-01", repaid: true }),
    invoice({ id: "due-today", faceValue: 10, dueDate: TODAY, soldPrice: 9, soldDate: "2026-05-15" }),
    invoice({ id: "foreign", faceValue: 7, currency: "XXX", dueDate: "2026-09-01" }),
  ],
  { open: ["auction"], aprs: [["bucket", 0.2]] },
)

assert.deepEqual(
  split.rows.map((row) => [row.id, row.status]),
  [
    ["wait", "eligible"],
    ["auction", "auction"],
    ["foreign", "eligible"],
  ],
)
assert.equal(split.decision.eligibleCount, 3)
assert.equal(split.decision.eligibleFace, 140)
assert.equal(split.decision.skippedEligible, 1)
assert.equal(split.clearedLevels.some((level) => level.apr === 0.2 && level.amount === 5), true)
assert.equal(split.rows.some((row) => row.id === "held"), false)

const historySlice = slice(
  [
    invoice({ id: "wait", faceValue: 100, dueDate: "2026-07-01" }),
    invoice({ id: "auction", faceValue: 40, dueDate: "2026-08-01" }),
    invoice({ id: "held", sellerId: "beta", obligorId: "north", faceValue: 5, dueDate: "2026-12-01", soldPrice: 4, soldDate: "2026-05-01", buyerBucketId: "bucket" }),
    invoice({ id: "late", faceValue: 20, dueDate: "2026-05-01", soldPrice: 18, soldDate: "2026-04-01" }),
    invoice({ id: "paid", sellerId: "beta", faceValue: 80, dueDate: "2026-01-01", soldPrice: 70, soldDate: "2025-12-01", repaid: true }),
    invoice({ id: "due-today", faceValue: 10, dueDate: TODAY, soldPrice: 9, soldDate: "2026-05-15" }),
    invoice({ id: "foreign", faceValue: 7, currency: "XXX", dueDate: "2026-09-01" }),
  ],
  { open: ["auction"], book: "history", window: "90", aprs: [["bucket", 0.2]] },
)

assert.equal(historySlice.decision.maturedFace, 110)
assert.equal(historySlice.decision.repaidFace, 80)
assert.equal(historySlice.decision.repaidShare, 0.7273)
assert.equal(historySlice.history.maturedFace, 30)
assert.equal(historySlice.history.repaidFace, 0)
assert.deepEqual(
  historySlice.rows.map((row) => row.id),
  ["late", "due-today"],
)
assert.equal(historySlice.rows.some((row) => row.id === "held"), false)

const bins = riskBins([
  { riskScore: 0, usd: 1 },
  { riskScore: 999, usd: 2 },
  { riskScore: 1000, usd: 4 },
  { riskScore: 10000, usd: 8 },
])
assert.equal(bins[0].low, 0)
assert.equal(bins[0].high, 999)
assert.equal(bins[0].amount, 3)
assert.equal(bins[1].low, 1000)
assert.equal(bins[1].amount, 4)
assert.equal(bins[9].low, 9000)
assert.equal(bins[9].high, 10000)
assert.equal(bins[9].amount, 8)

const ranks = slice([
  invoice({ id: "a", sellerId: "alpha", obligorId: "acme", faceValue: 100 }),
  invoice({ id: "b", sellerId: "beta", obligorId: "north", faceValue: 300 }),
])
const sellers = ranks.companies.filter((company) => company.role === "seller")
assert.equal(sellers.reduce((total, company) => total + company.face, 0), 400)
assert.equal(sellers.reduce((total, company) => total + (company.share ?? 0), 0), 1)

const sameParty = slice([invoice({ id: "same", sellerId: "alpha", obligorId: "alpha", faceValue: 100 })])
assert.equal(sameParty.companies.length, 1)
assert.equal(sameParty.companies[0].role, "both")
assert.equal(sameParty.companies[0].face, 100)

const compared = sharedBins([
  { id: "alpha", value: 0, face: 10 },
  { id: "beta", value: 10, face: 30 },
])
assert.equal(compared.length, 2)
assert.equal(compared[0].start, 0)
assert.equal(compared[1].end, 10)
assert.equal(compared[0].amount.alpha, 10)
assert.equal(compared[0].amount.beta, 0)
assert.equal(compared[1].amount.beta, 30)

const suggested = slice(
  [
    invoice({ id: "soon", faceValue: 10, dueDate: "2026-06-02" }),
    invoice({ id: "today", faceValue: 40, dueDate: TODAY }),
    invoice({ id: "held", faceValue: 5, dueDate: "2026-12-01", soldPrice: 4, soldDate: "2026-05-01", buyerBucketId: "bucket" }),
    invoice({ id: "wide", sellerId: "beta", faceValue: 1000, dueDate: "2026-07-01", soldPrice: 900, soldDate: "2026-05-01", buyerBucketId: "other" }),
  ],
  { aprs: [["bucket", 0.12], ["other", 0.2]] },
)
assert.equal(suggested.suggestion.faceMin, 10)
assert.equal(suggested.suggestion.faceMax, 40)
assert.equal(suggested.suggestion.tenorMin, 1)
assert.equal(suggested.suggestion.tenorMax, 1)
assert.equal(suggested.suggestion.apr, 0.2)
assert.equal(suggested.decision.eligibleFace, 50)
