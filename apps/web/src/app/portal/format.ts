import { daysUntilDue } from "@/app/match/match"

export function formatAmount(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—"
  const amount = Number(value)
  if (!Number.isFinite(amount)) return "—"
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)
}

// Chart axes reserve a fixed width, so full amounts like "10,000,000.00 USD" get clipped.
export function formatAxisAmount(value: number): string {
  if (!Number.isFinite(value)) return "—"
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

export function formatSignedAmount(value: number): string {
  if (!Number.isFinite(value)) return "—"
  const formatted = formatAmount(Math.abs(value))
  if (value > 0) return `+${formatted}`
  if (value < 0) return `-${formatted}`
  return formatted
}

export function formatWhen(value: string | null): string {
  if (!value) return "—"
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDateOnly(value)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(date)
}

export function formatJoined(value: string | null): string {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(date)
}

export function formatDateOnly(value: string | null): string {
  if (!value) return "—"
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return formatJoined(value)
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date)
}

function dayCount(days: number) {
  return Math.abs(days).toLocaleString("en-US")
}

export function formatDaysUntil(days: number | null): string {
  if (days === null) return "—"
  if (days === 0) return "today"
  const text = dayCount(days)
  if (days > 0) return `+${text}d`
  return `−${text}d`
}

function dueTitle(days: number) {
  if (days >= 0) return days === 1 ? "Due in 1 day" : `Due in ${dayCount(days)} days`
  const overdue = Math.abs(days)
  return overdue === 1 ? "1 day overdue" : `${dayCount(overdue)} days overdue`
}

function paidTitle(days: number) {
  return days === 1 ? "Paid in 1 day" : `Paid in ${days.toLocaleString("en-US")} days`
}

export type InvoiceDurationTone = "open" | "overdue" | "paid" | "empty"

export type InvoiceDuration = {
  text: string
  tone: InvoiceDurationTone
  title: string
}

export function formatInvoiceDuration(input: {
  today: string
  issued: string
  due: string
  repaid: boolean
  repaidOn: string | null
}): InvoiceDuration {
  if (!input.repaid) {
    const days = daysUntilDue(input.today, input.due)
    if (days === null) return { text: "—", tone: "empty", title: "" }
    return {
      text: formatDaysUntil(days),
      tone: days < 0 ? "overdue" : "open",
      title: dueTitle(days),
    }
  }
  const days = input.repaidOn ? daysUntilDue(input.issued, input.repaidOn) : null
  if (days === null || days < 0) return { text: "—", tone: "empty", title: "" }
  return {
    text: `${days.toLocaleString("en-US")}d`,
    tone: "paid",
    title: paidTitle(days),
  }
}

export function formatGoods(lines: { product: string; unit: string; amount: number }[]): string {
  return lines
    .map((line) => {
      const product = line.product.trim()
      const unit = line.unit.trim()
      const amount = Number.isFinite(line.amount)
        ? line.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })
        : ""
      return [amount, unit, product].filter(Boolean).join(" ")
    })
    .filter(Boolean)
    .join(", ")
}

export function formatChartTime(value: string, compact: boolean): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  if (compact) {
    return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(date)
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date)
}

export function formatApr(rate: number): string {
  const pct = rate * 100
  const text = Number.isInteger(pct)
    ? String(pct)
    : pct.toLocaleString("en-US", { maximumFractionDigits: 2 })
  return `${text}%`
}
