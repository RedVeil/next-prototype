import assert from "node:assert/strict"
import { accumulatedBook, applyRoleLens, applySellerLens, companyBookStats, rateHistogram, type CompanyStatsInput, type CompanyStatsInvoice, type RoleLens, type SellerLens } from "./company-stats"

const TODAY = "2026-06-01"

function invoice(patch: Partial<CompanyStatsInvoice> & Pick<CompanyStatsInvoice, "id">): CompanyStatsInvoice {
  return {
    sellerId: "seller",
    obligorId: "acme",
    faceValue: 0,
    currency: "USD",
    riskScore: 0,
    originationDate: "2026-01-01",
    dueDate: "2026-12-01",
    createdAt: "2026-01-01",
    soldPrice: null,
    soldDate: null,
    repaid: false,
    repaidDate: null,
    repaymentAmount: 0,
    buyerBucketId: null,
    buyerOrganisationId: null,
    ...patch,
  }
}

function books(patch: Partial<CompanyStatsInput> = {}) {
  return companyBookStats({
    organisationId: "seller",
    invoices: [],
    rounds: [],
    invitations: [],
    offers: [],
    lines: [],
    bucketAprs: [],
    names: [
      { id: "seller", name: "Seller Co" },
      { id: "acme", name: "Acme" },
      { id: "north", name: "North" },
      { id: "east", name: "East" },
    ],
    today: TODAY,
    usdRate: null,
    ...patch,
  })
}

function point<T extends { date: string }>(rows: T[], date: string) {
  return rows.find((row) => row.date === date)
}

function near(actual: number | null, expected: number) {
  assert.ok(actual !== null)
  assert.ok(Math.abs(actual - expected) < 1e-9)
}

function fixture(organisationId = "seller") {
  return books({
    organisationId,
    invoices: [
      invoice({
        id: "a",
        faceValue: 1000,
        riskScore: 1000,
        dueDate: "2027-01-01",
        soldPrice: 900,
        soldDate: "2026-01-01",
      }),
      invoice({
        id: "b",
        faceValue: 500,
        riskScore: 2000,
        dueDate: "2026-05-01",
        soldPrice: 500,
        soldDate: "2026-02-01",
        repaid: true,
        repaidDate: "2026-04-01",
        repaymentAmount: 500,
      }),
      invoice({
        id: "c",
        obligorId: "north",
        faceValue: 200,
        riskScore: 3000,
        originationDate: "2026-03-01",
        dueDate: "2026-04-01",
        createdAt: "2026-03-01",
      }),
      invoice({
        id: "d",
        obligorId: "east",
        faceValue: 100,
        riskScore: 4000,
        originationDate: "2026-01-15",
        dueDate: "2026-02-01",
        createdAt: "2026-01-15",
        soldPrice: 90,
        soldDate: "2026-01-20",
        repaid: true,
        repaidDate: "2026-02-11",
        repaymentAmount: 100,
      }),
    ],
    rounds: [
      { id: "r1", invoiceId: "a", status: "settled", createdAt: "2026-01-01", updatedAt: "2026-01-03" },
      { id: "r2", invoiceId: "a", status: "expired", createdAt: "2026-01-04", updatedAt: "2026-01-05" },
      { id: "rd", invoiceId: "d", status: "settled", createdAt: "2026-01-20", updatedAt: "2026-01-22" },
    ],
    invitations: [
      { roundId: "r1", state: "invited" },
      { roundId: "r1", state: "declined" },
      { roundId: "r2", state: "ignored" },
      { roundId: "rd", state: "invited" },
    ],
    offers: [
      { roundId: "r1", apr: 0.1 },
      { roundId: "r1", apr: 0.2 },
      { roundId: "r2", apr: 0.3 },
      { roundId: "rd", apr: 0.15 },
    ],
    lines: [{ invoiceId: "a", product: "Widgets", unit: "ea", amount: 2 }],
  })
}

function sellerChecks() {
  const seller = fixture().seller
  assert.equal(seller.empty, false)
  assert.equal(seller.originated.count, 4)
  assert.equal(seller.originated.face, 1800)
  assert.equal(seller.sold.count, 3)
  assert.equal(seller.sold.face, 1600)
  assert.equal(seller.sold.proceeds, 1490)
  assert.equal(seller.sold.discount, 110)
  assert.equal(seller.auctionInvoiceShare, 0.5)
  assert.equal(seller.auctionSettledShare, 2 / 3)
  assert.equal(seller.book.neverSold.count, 1)
  assert.equal(seller.book.soldUnpaid.face, 1000)
  assert.equal(seller.book.repaid.count, 2)
  assert.equal(seller.book.overdue.count, 1)
  assert.equal(seller.book.overdue.face, 200)
  const partition = [
    seller.partition.repaid,
    seller.partition.soldOverdue,
    seller.partition.soldCurrent,
    seller.partition.openAuction,
    seller.partition.neverSold,
  ]
  assert.equal(
    partition.reduce((total, row) => total + row.face, 0),
    seller.originated.face,
  )
  assert.equal(
    partition.reduce((total, row) => total + row.count, 0),
    seller.originated.count,
  )
  assert.equal(seller.partition.repaid.face, 600)
  assert.equal(seller.partition.soldRepaid.face, 600)
  assert.equal(seller.partition.soldCurrent.face, 1000)
  assert.equal(seller.partition.neverSold.face, 200)
  assert.equal(seller.concentration.parties[1]?.name, "North")
  assert.equal(seller.concentration.parties[1]?.face, 200)
  assert.deepEqual(seller.auction.rounds, { settled: 2, failed: 1, other: 0 })
  assert.equal(seller.repayment.matured, 3)
  assert.equal(seller.repayment.repaidShare, 2 / 3)
  assert.equal(seller.repayment.early, 1)
  assert.equal(seller.repayment.onTime, 0)
  assert.equal(seller.repayment.late, 1)
  assert.equal(seller.repayment.days.average, -10)
  assert.equal(seller.repayment.oldestOverdue, 61)
  near(seller.apr.weightedAverage, (0.1 * 1000 + (10 * 365) / (100 * 12) * 100) / 1600)
  assert.equal(seller.apr.weightedMedian, 0.1)
  assert.equal(seller.apr.min, 0)
  near(seller.apr.max, (10 * 365) / (100 * 12))
  near(seller.discount.weightedAverage, 110 / 1600)
  assert.equal(seller.discount.min, 0)
  assert.equal(seller.discount.max, 0.1)
  assert.equal(seller.clearedSales.length, 3)
  assert.equal(seller.clearedSales.reduce((total, sale) => total + sale.face, 0), 1600)
  const discountBins = rateHistogram(seller.clearedSales.map((sale) => ({ rate: sale.discount, face: sale.face })))
  assert.equal(discountBins.length, 3)
  assert.equal(discountBins[0]?.face, 500)
  assert.equal(discountBins[1]?.face, 0)
  assert.equal(discountBins[2]?.face, 1100)
  const aprBins = rateHistogram(seller.clearedSales.flatMap((sale) => (sale.apr === null ? [] : [{ rate: sale.apr, face: sale.face }])))
  assert.equal(aprBins.reduce((total, bin) => total + bin.face, 0), 1600)
  assert.equal(aprBins[aprBins.length - 1]?.face, 100)
  assert.equal(seller.risk.min, 1000)
  assert.equal(seller.risk.max, 4000)
  assert.equal(seller.risk.average, 2500)
  assert.deepEqual(
    seller.riskSamples.map((sample) => ({ score: sample.score, face: sample.face })),
    [
      { score: 1000, face: 1000 },
      { score: 2000, face: 500 },
      { score: 4000, face: 100 },
    ],
  )
  const riskBins = rateHistogram(seller.riskSamples.map((sample) => ({ rate: sample.score, face: sample.face })))
  assert.equal(riskBins.reduce((total, bin) => total + bin.face, 0), 1600)
  assert.equal(seller.tenor.contractual.average, 133.25)
  assert.equal(seller.tenor.contractual.median, 75.5)
  assert.equal(seller.tenor.atSale.median, 89)
  assert.equal(seller.tenor.remaining.average, 76.5)
  assert.equal(seller.tenor.contractual.samples.reduce((total, sample) => total + sample.face, 0), 1800)
  assert.deepEqual(
    seller.speed.originationToSale.samples.map((sample) => sample.days).sort((left, right) => left - right),
    [0, 5, 31],
  )
  assert.deepEqual(seller.tenor.remaining.samples.map((sample) => sample.days).sort((left, right) => left - right), [-61, 214])
  const tenorBins = rateHistogram(seller.tenor.contractual.samples.map((sample) => ({ rate: sample.days, face: sample.face })))
  assert.equal(tenorBins.reduce((total, bin) => total + bin.face, 0), 1800)
  assert.equal(seller.concentration.counterparties, 3)
  assert.equal(seller.concentration.largestName, "Acme")
  near(seller.concentration.largestShare, 1500 / 1800)
  assert.deepEqual(seller.concentration.currencies, [{ currency: "USD", face: 1800 }])
  assert.equal(seller.concentration.products[0]?.product, "Widgets")
  assert.equal(seller.auction.invited, 2)
  assert.equal(seller.auction.declined, 1)
  assert.equal(seller.auction.ignored, 1)
  assert.equal(seller.auction.bidsPerSettledRound, 1.5)
  assert.equal(seller.auction.bidAprMin, 0.1)
  assert.equal(seller.auction.bidAprMax, 0.3)
  assert.equal(seller.auction.failedShare, 1 / 3)
  assert.equal(seller.auction.daysToSettle.average, 2)
  assert.equal(seller.speed.originationToSale.median, 5)
  assert.equal(seller.speed.issuedToAuction.average, 2.5)
  assert.deepEqual(seller.concentration.byMonth.parties, {
    series: [
      { key: "acme", label: "Acme" },
      { key: "north", label: "North" },
      { key: "east", label: "East" },
    ],
    months: [
      { month: "2026-01", values: { acme: 1500, north: 0, east: 100 } },
      { month: "2026-03", values: { acme: 0, north: 200, east: 0 } },
    ],
  })
  assert.deepEqual(seller.concentration.byMonth.currencies, {
    series: [{ key: "USD", label: "USD" }],
    months: [
      { month: "2026-01", values: { USD: 1600 } },
      { month: "2026-03", values: { USD: 200 } },
    ],
  })
  assert.deepEqual(seller.concentration.byMonth.products, {
    series: [{ key: "widgets", label: "Widgets" }],
    months: [{ month: "2026-01", values: { widgets: 2 } }],
  })
  assert.equal(seller.speed.unsoldAge.average, 92)
  assert.deepEqual(seller.vintage, [
    { month: "2026-01", originated: 1600, sold: 1600, repaymentRate: 1 },
    { month: "2026-03", originated: 200, sold: 0, repaymentRate: 0 },
  ])

  const quiet = point(seller.volume, "2026-01-02")
  const first = point(seller.volume, "2026-01-01")
  const later = point(seller.volume, "2026-01-20")
  assert.deepEqual(first, { date: "2026-01-01", face: 1000, second: 900 })
  assert.deepEqual(quiet, { date: "2026-01-02", face: 0, second: 0 })
  assert.deepEqual(later, { date: "2026-01-20", face: 100, second: 90 })
  assert.equal(seller.volume[seller.volume.length - 1]?.date, TODAY)
  assert.deepEqual(point(seller.issuedSold, "2026-01-01"), { date: "2026-01-01", issued: 1500, sold: 1000, proceeds: 900 })
  assert.deepEqual(point(seller.issuedSold, "2026-01-02"), { date: "2026-01-02", issued: 0, sold: 0, proceeds: 0 })
  assert.deepEqual(point(seller.issuedSold, "2026-01-15"), { date: "2026-01-15", issued: 100, sold: 0, proceeds: 0 })
  assert.deepEqual(point(seller.issuedSold, "2026-01-20"), { date: "2026-01-20", issued: 0, sold: 100, proceeds: 90 })
  assert.deepEqual(point(seller.issuedSold, "2026-02-01"), { date: "2026-02-01", issued: 0, sold: 500, proceeds: 500 })
  assert.deepEqual(point(seller.issuedSold, "2026-03-01"), { date: "2026-03-01", issued: 200, sold: 0, proceeds: 0 })
  assert.equal(seller.issuedSold[seller.issuedSold.length - 1]?.date, TODAY)
  assert.deepEqual(point(seller.repayments, "2026-02-12"), { date: "2026-02-12", amount: 0 })
  assert.deepEqual(point(seller.repayments, "2026-04-01"), { date: "2026-04-01", amount: 500 })
}

function customerChecks() {
  const customer = fixture("acme").obligor
  assert.equal(customer.originated.face, 1500)
  assert.equal(customer.sold.face, 1500)
  assert.equal(customer.repayment.early, 1)
  assert.equal(customer.repayment.late, 0)
  near(customer.apr.weightedAverage, 100 / 1500)
  assert.equal(customer.apr.weightedMedian, 0.1)
  assert.equal(customer.auctionInvoiceShare, 0.5)
  assert.equal(customer.auctionSettledShare, 0.5)
  assert.equal(customer.concentration.counterparties, 1)
  assert.equal(customer.concentration.largestName, "Seller Co")
  assert.deepEqual(point(customer.volume, "2026-01-01"), { date: "2026-01-01", face: 1500, second: 1000 })
  assert.deepEqual(point(customer.volume, "2026-01-02"), { date: "2026-01-02", face: 0, second: 0 })
  assert.deepEqual(point(customer.volume, "2026-02-01"), { date: "2026-02-01", face: 0, second: 500 })
  assert.deepEqual(point(customer.repayments, "2026-04-01"), { date: "2026-04-01", amount: 500 })
  assert.deepEqual(
    customer.riskSamples.map((sample) => ({ score: sample.score, face: sample.face })),
    [
      { score: 1000, face: 1000 },
      { score: 2000, face: 500 },
    ],
  )
}

function emptyAndSkipChecks() {
  const empty = books({ organisationId: "nobody" })
  assert.equal(empty.seller.empty, true)
  assert.equal(empty.buyer.empty, true)
  assert.equal(empty.obligor.empty, true)
  assert.equal(empty.seller.volume.length, 0)
  assert.equal(empty.seller.repayments.length, 0)
  assert.equal(empty.seller.auctionInvoiceShare, null)
  assert.equal(empty.seller.riskSamples.length, 0)
  assert.equal(empty.buyer.riskSamples.length, 0)
  assert.equal(empty.obligor.riskSamples.length, 0)

  const skipped = books({
    invoices: [invoice({ id: "brl", currency: "BRL", faceValue: 100, obligorId: "acme" })],
  }).seller
  assert.equal(skipped.skipped, 1)
  assert.equal(skipped.originated.count, 1)
  assert.equal(skipped.originated.face, 0)
  assert.equal(skipped.volume.length, 0)

  const open = books({
    invoices: [invoice({ id: "o", faceValue: 50, originationDate: "2026-05-01", dueDate: "2026-08-01", createdAt: "2026-05-01" })],
    rounds: [{ id: "ro", invoiceId: "o", status: "open", createdAt: "2026-05-02", updatedAt: "2026-05-02" }],
  }).seller
  assert.equal(open.book.openRound.count, 1)
  assert.equal(open.book.openRound.face, 50)
  assert.equal(open.book.neverSold.count, 1)
  assert.equal(open.auctionInvoiceShare, 1)
  assert.equal(open.auctionSettledShare, 0)
  assert.equal(open.speed.unsoldAge.average, 31)
  assert.equal(open.partition.openAuction.face, 50)
  assert.equal(open.partition.neverSold.face, 0)
  assert.deepEqual(open.auction.rounds, { settled: 0, failed: 0, other: 1 })
}

function issueDateIgnoresUpload() {
  const seller = books({
    invoices: [
      invoice({
        id: "late-upload",
        faceValue: 40,
        originationDate: "2026-02-01",
        createdAt: "2026-04-01",
      }),
    ],
    rounds: [{ id: "ru", invoiceId: "late-upload", status: "open", createdAt: "2026-02-04", updatedAt: "2026-02-04" }],
    lines: [{ invoiceId: "late-upload", product: "Soy", unit: "kg", amount: 3 }],
  }).seller
  assert.equal(seller.speed.issuedToAuction.average, 3)
  assert.deepEqual(point(seller.issuedSold, "2026-02-01"), { date: "2026-02-01", issued: 40, sold: 0, proceeds: 0 })
  assert.equal(point(seller.issuedSold, "2026-04-01")?.issued, 0)
  assert.deepEqual(seller.concentration.byMonth.parties.months, [{ month: "2026-02", values: { acme: 40 } }])
  assert.deepEqual(seller.concentration.byMonth.products.months, [{ month: "2026-02", values: { soy: 3 } }])
}

function soldStatusUsesFaceOfSoldInvoices() {
  const seller = books({
    invoices: [
      invoice({
        id: "sold-paid",
        faceValue: 100,
        soldPrice: 90,
        soldDate: "2026-01-02",
        dueDate: "2026-03-01",
        repaid: true,
        repaidDate: "2026-02-01",
        repaymentAmount: 100,
      }),
      invoice({
        id: "unsold-paid",
        faceValue: 50,
        dueDate: "2026-03-01",
        repaid: true,
        repaidDate: "2026-02-01",
        repaymentAmount: 50,
      }),
      invoice({ id: "sold-future", faceValue: 40, soldPrice: 30, soldDate: "2026-01-02", dueDate: "2026-12-01" }),
      invoice({ id: "sold-today", faceValue: 7, soldPrice: 6, soldDate: "2026-01-02", dueDate: TODAY }),
      invoice({ id: "sold-overdue", faceValue: 10, soldPrice: 8, soldDate: "2026-01-02", dueDate: "2026-05-01" }),
      invoice({ id: "unsold", faceValue: 25, dueDate: "2026-04-01" }),
    ],
  }).seller
  assert.equal(seller.originated.face, 232)
  assert.equal(seller.sold.face, 157)
  assert.equal(seller.partition.soldRepaid.face, 100)
  assert.equal(seller.partition.soldRepaid.count, 1)
  assert.equal(seller.partition.soldCurrent.face, 47)
  assert.equal(seller.partition.soldOverdue.face, 10)
  assert.equal(seller.partition.repaid.face, 150)
}

function lensChecks() {
  const base: CompanyStatsInput = {
    organisationId: "seller",
    invoices: [
      invoice({ id: "a", faceValue: 1000, soldPrice: 900, soldDate: "2026-01-01" }),
      invoice({ id: "b", faceValue: 500, soldPrice: 500, soldDate: "2026-02-01" }),
      invoice({ id: "c", obligorId: "north", faceValue: 200, currency: "BRL" }),
      invoice({ id: "d", obligorId: "east", faceValue: 100 }),
      invoice({ id: "owed", sellerId: "other", obligorId: "seller", faceValue: 40 }),
    ],
    rounds: [],
    invitations: [],
    offers: [],
    lines: [
      { invoiceId: "a", product: "Widgets", unit: "ea", amount: 2 },
      { invoiceId: "a", product: "Soy", unit: "kg", amount: 3 },
    ],
    bucketAprs: [],
    names: [
      { id: "seller", name: "Seller Co" },
      { id: "acme", name: "Acme" },
      { id: "north", name: "North" },
      { id: "east", name: "East" },
      { id: "other", name: "Other" },
    ],
    today: TODAY,
    usdRate: null,
  }
  const open: SellerLens = { obligorIds: [], currencies: [], products: [] }
  const full = companyBookStats(base)
  assert.equal(companyBookStats(applySellerLens(base, open)).seller.originated.face, full.seller.originated.face)
  assert.equal(companyBookStats(applySellerLens(base, { ...open, obligorIds: ["acme", "north"] })).seller.originated.count, 3)
  assert.equal(companyBookStats(applySellerLens(base, { obligorIds: ["acme", "north"], currencies: ["USD"], products: [] })).seller.originated.count, 2)
  const soy = companyBookStats(applySellerLens(base, { ...open, products: ["soy"] }))
  assert.equal(soy.seller.originated.count, 1)
  assert.equal(soy.seller.originated.face, 1000)
  const narrowed = companyBookStats(applySellerLens(base, { ...open, obligorIds: ["north"] }))
  assert.equal(narrowed.seller.originated.face, 0)
  assert.equal(narrowed.obligor.originated.face, full.obligor.originated.face)
  assert.equal(narrowed.obligor.originated.count, 1)
  assert.equal(narrowed.buyer.originated.face, full.buyer.originated.face)
}

function buyerChecks() {
  const bought = invoice({
    id: "bought",
    sellerId: "other",
    obligorId: "acme",
    buyerOrganisationId: "seller",
    faceValue: 40,
    currency: "USD",
  })
  const also = invoice({
    id: "also",
    sellerId: "other",
    obligorId: "north",
    buyerOrganisationId: "seller",
    faceValue: 25,
    currency: "USD",
  })
  const elsewhere = invoice({
    id: "elsewhere",
    sellerId: "east",
    obligorId: "acme",
    buyerOrganisationId: "seller",
    faceValue: 10,
    currency: "BRL",
  })
  const input: CompanyStatsInput = {
    organisationId: "seller",
    invoices: [
      bought,
      also,
      elsewhere,
      invoice({ id: "own", faceValue: 100 }),
      invoice({ id: "owed-by-us", sellerId: "other", obligorId: "seller", faceValue: 70 }),
      invoice({ id: "owed-east", sellerId: "east", obligorId: "seller", faceValue: 15 }),
    ],
    rounds: [],
    invitations: [],
    offers: [],
    lines: [],
    bucketAprs: [],
    names: [
      { id: "seller", name: "Seller Co" },
      { id: "other", name: "Other" },
      { id: "acme", name: "Acme" },
      { id: "north", name: "North" },
      { id: "east", name: "East" },
    ],
    today: TODAY,
    usdRate: null,
  }
  const open: RoleLens = { sellerIds: [], obligorIds: [], currencies: [], products: [] }
  const full = companyBookStats(input)
  assert.equal(full.buyer.originated.count, 3)
  assert.equal(full.buyer.originated.face, 65)
  assert.equal(full.seller.originated.count, 1)
  assert.equal(full.seller.originated.face, 100)
  const both = companyBookStats(applyRoleLens(input, "buyer", { ...open, sellerIds: ["other"], obligorIds: ["acme"] }))
  assert.equal(both.buyer.originated.count, 1)
  assert.equal(both.buyer.originated.face, 40)
  const obligorFiltered = companyBookStats(applyRoleLens(input, "obligor", { ...open, sellerIds: ["other"] }))
  assert.equal(obligorFiltered.seller.originated.face, full.seller.originated.face)
  assert.equal(obligorFiltered.buyer.originated.face, full.buyer.originated.face)
  assert.equal(obligorFiltered.seller.originated.count, full.seller.originated.count)
  assert.equal(obligorFiltered.buyer.originated.count, full.buyer.originated.count)
  assert.equal(obligorFiltered.obligor.originated.face, 70)
  assert.equal(full.obligor.originated.face, 85)
  assert.equal(full.buyer.boughtRepaid.length, 0)
  assert.equal(full.seller.boughtRepaid.length, 0)
}

function buyerBoughtRepaid() {
  const buyer = books({
    invoices: [
      invoice({
        id: "early",
        sellerId: "other",
        buyerOrganisationId: "seller",
        faceValue: 40,
        soldPrice: 36,
        soldDate: "2026-01-05",
        repaid: true,
        repaidDate: "2026-02-01",
        repaymentAmount: 40,
      }),
      invoice({
        id: "same-day",
        sellerId: "east",
        buyerOrganisationId: "seller",
        faceValue: 25,
        soldPrice: 20,
        soldDate: "2026-01-05",
      }),
      invoice({
        id: "later",
        sellerId: "other",
        buyerOrganisationId: "seller",
        faceValue: 10,
        soldPrice: 9,
        soldDate: "2026-03-01",
        repaid: true,
        repaidDate: "2026-03-01",
        repaymentAmount: 10,
      }),
      invoice({
        id: "foreign",
        sellerId: "other",
        buyerOrganisationId: "seller",
        faceValue: 100,
        currency: "BRL",
        soldPrice: 90,
        soldDate: "2026-01-05",
      }),
    ],
    names: [
      { id: "seller", name: "Seller Co" },
      { id: "other", name: "Other" },
      { id: "acme", name: "Acme" },
      { id: "east", name: "East" },
    ],
  }).buyer
  assert.deepEqual(point(buyer.boughtRepaid, "2026-01-05"), { date: "2026-01-05", bought: 65, repaid: 0 })
  assert.deepEqual(point(buyer.boughtRepaid, "2026-01-06"), { date: "2026-01-06", bought: 0, repaid: 0 })
  assert.deepEqual(point(buyer.boughtRepaid, "2026-02-01"), { date: "2026-02-01", bought: 0, repaid: 40 })
  assert.deepEqual(point(buyer.boughtRepaid, "2026-03-01"), { date: "2026-03-01", bought: 10, repaid: 10 })
  assert.equal(buyer.boughtRepaid[buyer.boughtRepaid.length - 1]?.date, TODAY)
  assert.deepEqual(
    buyer.riskSamples.map((sample) => sample.face),
    [40, 25, 10],
  )
  assert.equal(buyer.riskSamples.every((sample) => sample.score === 0), true)
}

function productIgnoresUnit() {
  const input: CompanyStatsInput = {
    organisationId: "seller",
    invoices: [
      invoice({ id: "kg", faceValue: 10 }),
      invoice({ id: "tons", faceValue: 20, originationDate: "2026-02-01" }),
      invoice({ id: "other", faceValue: 5 }),
    ],
    rounds: [],
    invitations: [],
    offers: [],
    lines: [
      { invoiceId: "kg", product: "Soy", unit: "kg", amount: 3 },
      { invoiceId: "tons", product: " soy ", unit: "tons", amount: 2 },
      { invoiceId: "other", product: "Widgets", unit: "ea", amount: 1 },
    ],
    bucketAprs: [],
    names: [
      { id: "seller", name: "Seller Co" },
      { id: "acme", name: "Acme" },
    ],
    today: TODAY,
    usdRate: null,
  }
  const seller = companyBookStats(input).seller
  assert.deepEqual(seller.concentration.byMonth.products, {
    series: [
      { key: "soy", label: "Soy" },
      { key: "widgets", label: "Widgets" },
    ],
    months: [
      { month: "2026-01", values: { soy: 3, widgets: 1 } },
      { month: "2026-02", values: { soy: 2, widgets: 0 } },
    ],
  })
  const filtered = companyBookStats(applySellerLens(input, { obligorIds: [], currencies: [], products: ["soy"] }))
  assert.equal(filtered.seller.originated.count, 2)
  assert.equal(filtered.seller.originated.face, 30)
}

function accumulatedChecks() {
  const book = accumulatedBook({
    organisationId: "",
    invoices: [
      invoice({ id: "left", sellerId: "seller", faceValue: 100, currency: "USD" }),
      invoice({ id: "right", sellerId: "east", obligorId: "north", faceValue: 40, currency: "USD" }),
    ],
    rounds: [],
    invitations: [],
    offers: [],
    lines: [],
    bucketAprs: [],
    names: [
      { id: "seller", name: "Seller Co" },
      { id: "east", name: "East" },
      { id: "acme", name: "Acme" },
      { id: "north", name: "North" },
    ],
    today: TODAY,
    usdRate: null,
  })
  assert.equal(book.originated.count, 2)
  assert.equal(book.originated.face, 140)
  assert.deepEqual(
    book.concentration.parties.map((party) => party.name),
    ["Acme", "North"],
  )
  assert.deepEqual(
    book.concentration.byMonth.sellers.series.map((series) => series.label),
    ["Seller Co", "East"],
  )
}

accumulatedChecks()
sellerChecks()
productIgnoresUnit()
customerChecks()
emptyAndSkipChecks()
issueDateIgnoresUpload()
soldStatusUsesFaceOfSoldInvoices()
lensChecks()
buyerChecks()
buyerBoughtRepaid()
console.log("company stats ok")
