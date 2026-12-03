import assert from "node:assert/strict"
import { lowestAprPerInvestor, type EligibleBucket } from "./match"

function bucket(bucketId: string, organisationId: string, apr: number): EligibleBucket {
  return {
    bucketId,
    organisationId,
    label: bucketId,
    apr,
    price: 0,
    offer: 0,
    discountPercent: 0,
    priceDetail: "",
  }
}

function lowestApr() {
  assert.deepEqual(lowestAprPerInvestor([]), [])

  const expensive = bucket("b-high", "investor-a", 0.12)
  const cheap = bucket("b-low", "investor-a", 0.08)
  const other = bucket("b-other", "investor-b", 0.15)
  const chosen = lowestAprPerInvestor([expensive, other, cheap])
  assert.deepEqual(
    chosen.map((item) => item.bucketId),
    ["b-low", "b-other"],
  )

  const tiedLater = bucket("b-aaa", "investor-a", 0.1)
  const tiedEarlier = bucket("b-zzz", "investor-a", 0.1)
  const tied = lowestAprPerInvestor([tiedEarlier, other, tiedLater])
  assert.deepEqual(
    tied.map((item) => item.bucketId),
    ["b-aaa", "b-other"],
  )
}

lowestApr()
console.log("lowest apr invite ok")
