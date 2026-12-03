import assert from "node:assert/strict"
import { invoiceDiscount } from "./invoice-discount"

function discountCheck() {
  const priced = invoiceDiscount(365, 355, "2026-01-01", "2026-01-11")
  assert.deepEqual(priced, { amount: 10, apr: 1 })

  const face = 1000
  const apr = 0.12
  const days = 30
  const amount = (face * apr * days) / 365
  const inverted = invoiceDiscount(face, face - amount, "2026-01-01", "2026-01-31")
  assert.ok(inverted)
  assert.ok(Math.abs(inverted.amount - amount) < 1e-9)
  assert.ok(Math.abs((inverted.apr ?? 0) - apr) < 1e-12)

  assert.equal(invoiceDiscount(365, null, "2026-01-01", "2026-01-11"), null)
  assert.deepEqual(invoiceDiscount(365, 355, null, "2026-01-11"), { amount: 10, apr: null })
  assert.deepEqual(invoiceDiscount(365, 355, "2026-01-11", "2026-01-11"), { amount: 10, apr: null })
  assert.deepEqual(invoiceDiscount(365, 355, "2026-01-12", "2026-01-11"), { amount: 10, apr: null })
  assert.deepEqual(invoiceDiscount(0, 10, "2026-01-01", "2027-01-01"), { amount: -10, apr: null })
  assert.deepEqual(invoiceDiscount(365, 365, "2026-01-01", "2027-01-01"), { amount: 0, apr: 0 })
  assert.deepEqual(invoiceDiscount(100, 110, "2026-01-01", "2027-01-01"), { amount: -10, apr: -0.1 })
}

discountCheck()
console.log("invoice discount ok")
