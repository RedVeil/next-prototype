import assert from "node:assert/strict"
import { mandateLabel, placeTip } from "./invoice-record"

function placeCheck() {
  const below = placeTip({ top: 20, left: 30, bottom: 40 }, { width: 80, height: 24 }, { width: 400, height: 300 })
  assert.deepEqual(below, { top: 46, left: 30 })

  const shifted = placeTip({ top: 20, left: 360, bottom: 40 }, { width: 80, height: 24 }, { width: 400, height: 300 })
  assert.deepEqual(shifted, { top: 46, left: 312 })

  const above = placeTip({ top: 260, left: 30, bottom: 280 }, { width: 80, height: 24 }, { width: 400, height: 300 })
  assert.deepEqual(above, { top: 230, left: 30 })

  const pinned = placeTip({ top: 4, left: -20, bottom: 20 }, { width: 80, height: 24 }, { width: 400, height: 300 })
  assert.deepEqual(pinned, { top: 26, left: 8 })
}

function mandateName() {
  assert.equal(mandateLabel([]), "—")
  assert.equal(mandateLabel(["Low Risk Compete"]), "Low Risk Compete")
  assert.equal(mandateLabel(["Catch All - High APY"]), "Catch All - Hig...")
  assert.equal(mandateLabel(["123456789012345678"]), "123456789012345678")
  assert.equal(mandateLabel(["1234567890123456789"]), "123456789012345...")
}

placeCheck()
mandateName()
console.log("invoice tip ok")
