import assert from "node:assert/strict"
import { invoiceIsPast } from "./portfolio"

const today = "2026-12-04"

assert.equal(invoiceIsPast("2026-12-04", today), false)
assert.equal(invoiceIsPast("2026-12-05", today), false)
assert.equal(invoiceIsPast("2026-12-03", today), true)
assert.equal(invoiceIsPast("2026-01-01", today), true)
assert.equal(invoiceIsPast("", today), false)
assert.equal(invoiceIsPast("not-a-date", today), false)

console.log("portfolio past invoices ok")
