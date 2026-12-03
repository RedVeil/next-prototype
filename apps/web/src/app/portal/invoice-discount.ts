import { daysUntilDue } from "../match/match"

export function invoiceDiscount(
  face: number,
  price: number | null,
  tenorFrom: string | null,
  due: string,
): { amount: number; apr: number | null } | null {
  if (price === null || !Number.isFinite(price) || !Number.isFinite(face)) return null
  const amount = face - price
  const start = tenorFrom?.slice(0, 10) ?? ""
  const days = /^\d{4}-\d{2}-\d{2}$/.test(start) ? daysUntilDue(start, due.slice(0, 10)) : null
  if (days === null || days <= 0 || face <= 0) return { amount, apr: null }
  const apr = (amount * 365) / (face * days)
  return { amount, apr: Number.isFinite(apr) ? apr : null }
}
