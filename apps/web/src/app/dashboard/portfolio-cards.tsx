import type { ReactNode } from "react"
import { roundMoney } from "@/app/sandbox/settle"
import { Card } from "@/app/ui/card"
import { AddInvoiceButton } from "../portal/seller-controls"
import { formatAmount } from "../portal/format"
import { chartPalette } from "../chart-palette"
import type { MultisigXrp, PortfolioParts } from "./portfolio"

const segments = [
  { key: "availableCash", name: "Available cash", color: chartPalette.blue },
  { key: "reservedCash", name: "Reserved cash", color: chartPalette.amber },
  { key: "boughtInvoices", name: "Bought invoices", color: chartPalette.green },
  { key: "reservedInvoices", name: "Reserved invoices", color: chartPalette.violet },
  { key: "availableInvoices", name: "Available invoices", color: chartPalette.stone },
] as const

function money(amount: number) {
  return `${formatAmount(amount)} RLUSD`
}

function shares(parts: PortfolioParts) {
  const amounts = segments.map((segment) => parts[segment.key])
  const total = amounts.reduce((sum, amount) => sum + amount, 0)
  if (total <= 0) return { total, shown: [] as Array<(typeof segments)[number] & { amount: number; percent: number }> }
  const raw = amounts.map((amount) => (amount / total) * 100)
  const percents = raw.map((value) => Math.floor(value))
  let left = 100 - percents.reduce((sum, value) => sum + value, 0)
  const order = raw
    .map((value, index) => ({ index, fraction: value - percents[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  for (const item of order) {
    if (left <= 0) break
    percents[item.index] += 1
    left -= 1
  }
  const shown = segments.flatMap((segment, index) => {
    if (amounts[index] <= 0) return []
    return [{ ...segment, amount: amounts[index], percent: percents[index] }]
  })
  return { total, shown }
}

function xrpLines(xrp: MultisigXrp) {
  if (xrp.kind === "none") return null
  if (xrp.kind === "unknown") return <p className="text-sm text-muted">Unknown</p>
  if (xrp.kind === "unfunded") return <p className="text-sm text-muted">Unfunded</p>
  return (
    <>
      <p className="text-sm">{xrp.free} XRP</p>
      <p className="text-sm text-muted">{xrp.reserved} XRP reserved</p>
    </>
  )
}

function writesLabel(amount: number, shown: Array<{ amount: number }>, total: number) {
  const largest = shown.reduce((max, part) => Math.max(max, part.amount), 0)
  if (amount >= largest) return true
  const others = shown.reduce((sum, part) => sum + (part.amount < largest ? part.amount : 0), 0)
  return total > 0 && others / total >= 0.01
}

function PortfolioCard({ parts, xrp }: { parts: PortfolioParts; xrp: MultisigXrp }) {
  const { total, shown } = shares(parts)
  return (
    <Card variant="surface" padding="lg" as="section" className="flex h-full flex-col lg:col-span-2">
      <p className="text-sm text-muted">Portfolio</p>
      <div className="mt-2 flex items-start justify-between gap-4">
        <div>
          <p className="text-3xl font-semibold tracking-tight">{money(total)}</p>
          <p className="mt-2 text-sm text-muted">
            <span className="text-foreground">{money(parts.availableCash)}</span> Available cash
          </p>
        </div>
        <div className="text-right">{xrpLines(xrp)}</div>
      </div>
      {shown.length === 0 ? (
        <div className="mt-auto pt-6">
          <div className="h-8 rounded bg-stone-200" />
        </div>
      ) : (
        <div className="mt-auto pt-6">
          <div className="flex gap-1">
            {shown.map((part) => (
              <div key={part.key} style={{ width: `${(part.amount / total) * 100}%` }} className="min-w-0 overflow-hidden">
                {writesLabel(part.amount, shown, total) ? (
                  <>
                    <p className="text-2xl font-semibold tracking-tight">{part.percent}%</p>
                    <p className="truncate text-xs text-muted">{part.name}</p>
                  </>
                ) : null}
              </div>
            ))}
          </div>
          <div className="mt-3 flex h-8 gap-1">
            {shown.map((part) => (
              <div
                key={part.key}
                style={{ width: `${(part.amount / total) * 100}%`, backgroundColor: part.color }}
                className="rounded"
              />
            ))}
          </div>
        </div>
      )}
    </Card>
  )
}

function Breakdown({
  title,
  total,
  lines,
  children,
}: {
  title: string
  total: number
  lines: Array<{ label: string; amount: number }>
  children?: ReactNode
}) {
  return (
    <Card variant="surface" padding="lg" as="section" className="flex h-full flex-col">
      <p className="text-sm text-muted">{title}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{money(total)}</p>
      <div className="mt-4 grid gap-2">
        {lines.map((line) => (
          <div key={line.label} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted">{line.label}</span>
            <span className="text-right">{money(line.amount)}</span>
          </div>
        ))}
      </div>
      {children}
    </Card>
  )
}

export function PortfolioRow({
  parts,
  multisigXrp,
  seller,
  organisations,
}: {
  parts: PortfolioParts
  multisigXrp: MultisigXrp
  seller: boolean
  organisations: { id: string; legalName: string }[]
}) {
  const cash = roundMoney(parts.availableCash + parts.reservedCash)
  const invoices = roundMoney(parts.boughtInvoices + parts.reservedInvoices + parts.availableInvoices)
  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <PortfolioCard parts={parts} xrp={multisigXrp} />
      <Breakdown
        title="Cash"
        total={cash}
        lines={[
          { label: "Available", amount: parts.availableCash },
          { label: "Reserved", amount: parts.reservedCash },
        ]}
      />
      <Breakdown
        title="Invoices"
        total={invoices}
        lines={[
          { label: "Bought", amount: parts.boughtInvoices },
          { label: "Reserved", amount: parts.reservedInvoices },
          { label: "Available", amount: parts.availableInvoices },
        ]}
      >
        {seller ? (
          <div className="mt-4">
            <AddInvoiceButton label="Upload Invoice" organisations={organisations} fullWidth variant="secondary" />
          </div>
        ) : null}
      </Breakdown>
    </div>
  )
}
