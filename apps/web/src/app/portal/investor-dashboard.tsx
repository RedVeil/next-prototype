"use client"

import { useState } from "react"
import { daysUntilDue } from "@/app/match/match"
import { Badge } from "@/app/ui/badge"
import { Button } from "@/app/ui/button"
import { Card } from "@/app/ui/card"
import { Fact } from "@/app/ui/fact"
import { Chevron } from "@/app/ui/icons"
import { Stat } from "@/app/ui/stat"
import { formatAmount, formatApr, formatJoined, formatWhen } from "./format"
import { InvoiceFacts, InvoiceRecordTable, type InvoiceRecord, type InvoiceSortKey } from "./invoice-record"
import { useLocalDate } from "./local-date"
import { MoneyGroup } from "./money-value"
import type {
  DashboardBucket,
  DashboardHistoryInvoice,
  DashboardHistoryItem,
  DashboardPosition,
  DashboardStats,
} from "./investor-data"

const HISTORY_LABEL: Record<DashboardHistoryItem["type"], string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  purchase: "Bought invoice",
  sale: "Sold invoice",
  repayment: "Repayment",
}

export function Buckets({
  buckets,
  features,
  onCreate,
  onEdit,
  onDelete,
  onStatus,
}: {
  buckets: DashboardBucket[]
  features: { id: string; name: string }[]
  onCreate: () => void
  onEdit: (bucket: DashboardBucket) => void
  onDelete: (id: string) => void
  onStatus: (id: string, status: "active" | "paused") => Promise<void>
}) {
  const featureName = new Map(features.map((feature) => [feature.id, feature.name]))
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <p className="text-sm text-neutral-500">Your mandates. These decide which invoices we offer you.</p>
        <Button size="sm" className="shrink-0" onClick={onCreate}>
          Create Mandate
        </Button>
      </div>
      <ul className="mt-4 space-y-3">
        {buckets.length === 0 ? <li className="text-sm text-neutral-500">No mandates yet.</li> : null}
        {buckets.map((bucket) => {
          const active = bucket.status === "active"
          const featureChips = bucket.featureChoices.flatMap((choice) => {
            if (choice.mode !== "yes" && choice.mode !== "no") return []
            const name = featureName.get(choice.id) ?? choice.id
            return [choice.mode === "yes" ? `Has ${name}` : `Has not ${name}`]
          })
          return (
            <Card key={bucket.id} as="li">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <p className="text-lg font-semibold tracking-tight text-neutral-900">{bucket.name}</p>
                  <Badge tone={active ? "positive" : "warning"}>{active ? "Active" : "Paused"}</Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="quiet" size="sm" onClick={() => onEdit(bucket)}>
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    size="sm"
                    onClick={() => onStatus(bucket.id, active ? "paused" : "active")}
                  >
                    {active ? "Pause" : "Activate"}
                  </Button>
                  <button
                    type="button"
                    onClick={() => onDelete(bucket.id)}
                    className="inline-flex h-9 items-center rounded-md border border-red-200 bg-white px-3 text-sm font-medium text-red-700"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3 border-t border-border pt-4 text-sm">
                <Fact numeric ink label="APR" value={formatApr(bucket.apr)} />
                <Fact numeric ink label="Face value" value={`${formatAmount(bucket.faceMin)}–${formatAmount(bucket.faceMax)}`} />
                <Fact numeric ink label="Tenor" value={tenorLabel(bucket.tenorMin, bucket.tenorMax)} />
                <Fact numeric ink label="Risk" value={`${bucket.riskLow}–${bucket.riskHigh}`} />
                <Fact numeric ink label="Capacity" value={capacityLabel(bucket)} />
                <Fact numeric ink label="Countries" value={<MatchValues values={bucket.countries} />} />
                <Fact numeric ink label="Currencies" value={<MatchValues values={bucket.currencies} />} />
                <Fact numeric ink label="Industries" value={<MatchValues values={bucket.industries} />} />
                {featureChips.length > 0 ? (
                  <Fact numeric ink label="Features" value={<MatchValues values={featureChips} />} />
                ) : null}
              </dl>
            </Card>
          )
        })}
      </ul>
    </div>
  )
}

function MatchValues({ values }: { values: string[] }) {
  if (values.length === 0) return <span className="font-normal text-neutral-500">Any</span>
  return (
    <span className="flex flex-wrap gap-1">
      {values.map((value) => (
        <span key={value} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
          {value}
        </span>
      ))}
    </span>
  )
}

function tenorLabel(min: number | null, max: number | null) {
  if (min === null && max === null) return "Any"
  if (min === null) return `Up to ${max} days`
  if (max === null) return `${min}+ days`
  return `${min}–${max} days`
}

function capacityLabel(bucket: DashboardBucket) {
  if (bucket.exposureKind === "portfolio_percent") {
    return bucket.exposureLimitPercent === null ? "—" : `${formatAmount(bucket.exposureLimitPercent)}% of portfolio`
  }
  return bucket.exposureLimitUsd === null ? "—" : `${formatAmount(bucket.exposureLimitUsd)} USD`
}

type SortDir = "asc" | "desc"

function positionSortValue(position: DashboardPosition, field: InvoiceSortKey, today: string): string | number | null {
  if (field === "invoice") return position.documentId
  if (field === "customer") return position.customer
  if (field === "goods") return position.goods
  if (field === "issued") return position.issued
  if (field === "value") return position.faceValue
  if (field === "sell") return position.soldPrice
  if (field === "discount") return position.soldPrice === null ? null : position.faceValue - position.soldPrice
  if (field === "buckets") return position.buckets.map((name) => name.trim()).find(Boolean) || null
  if (position.status === "repaid") {
    if (!position.repaidOn) return null
    const days = daysUntilDue(position.issued, position.repaidOn)
    return days === null || days < 0 ? null : days
  }
  return daysUntilDue(today, position.dueDate)
}

function compareSorted(left: string | number | null, right: string | number | null, dir: SortDir) {
  if (left === null && right === null) return 0
  if (left === null) return 1
  if (right === null) return -1
  if (left === right) return 0
  const delta = left < right ? -1 : 1
  return dir === "desc" ? -delta : delta
}

function sortPositions(positions: DashboardPosition[], field: InvoiceSortKey, dir: SortDir, today: string) {
  return [...positions].sort((left, right) =>
    compareSorted(positionSortValue(left, field, today), positionSortValue(right, field, today), dir),
  )
}

export function Positions({ positions, rate }: { positions: DashboardPosition[] | undefined; rate: number | null }) {
  const today = useLocalDate()
  const [sort, setSort] = useState<InvoiceSortKey>("issued")
  const [dir, setDir] = useState<SortDir>("desc")
  const source = positions ?? []
  if (source.length === 0) return <p className="text-sm text-neutral-500">No owned invoices.</p>
  const rows = sortPositions(source, sort, dir, today)

  function onSort(key: InvoiceSortKey) {
    if (sort === key) setDir((current) => (current === "asc" ? "desc" : "asc"))
    else {
      setSort(key)
      setDir("asc")
    }
  }

  return (
    <InvoiceRecordTable
      rows={rows.map(positionRecord)}
      rate={rate}
      today={today}
      showBuckets
      sort={sort}
      dir={dir}
      onSort={onSort}
    />
  )
}

function positionRecord(position: DashboardPosition): InvoiceRecord {
  return {
    id: position.id,
    documentId: position.documentId,
    customer: position.customer,
    customerId: position.customerId || undefined,
    goods: position.goods,
    issued: position.issued,
    dueDate: position.dueDate,
    repaid: position.status === "repaid",
    repaidOn: position.repaidOn,
    faceValue: position.faceValue,
    currency: position.currency,
    price: position.soldPrice,
    tenorFrom: position.soldDate,
    saleRate: position.saleRate,
    buckets: position.buckets,
  }
}

export function History({ items, rate }: { items: DashboardHistoryItem[]; rate: number | null }) {
  const today = useLocalDate()
  if (items.length === 0) {
    return <p className="text-sm text-neutral-500">No deposits, withdrawals, purchases, sales, or repayments yet.</p>
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <HistoryEntry key={item.id} item={item} rate={rate} today={today} />
      ))}
    </ul>
  )
}

function HistoryEntry({ item, rate, today }: { item: DashboardHistoryItem; rate: number | null; today: string }) {
  const [open, setOpen] = useState(false)
  const invoice = item.invoice
  return (
    <Card as="li">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm text-neutral-500">{formatWhen(item.at)}</p>
          {invoice ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((current) => !current)}
              className="mt-1 inline-flex items-center gap-1.5 text-lg font-semibold tracking-tight text-neutral-900"
            >
              {HISTORY_LABEL[item.type]}
              <Chevron open={open} />
            </button>
          ) : (
            <p className="mt-1 text-lg font-semibold tracking-tight text-neutral-900">{HISTORY_LABEL[item.type]}</p>
          )}
        </div>
        <div className="text-sm font-semibold tabular-nums">
          {item.amount === null ? (
            "—"
          ) : (
            <MoneyGroup
              rows={[{ amount: item.amount, currency: item.unit }]}
              rate={item.type === "sale" || item.type === "purchase" ? invoice?.saleRate ?? rate : rate}
              compact
            />
          )}
        </div>
      </div>
      {invoice && open ? <InvoiceFacts row={historyRecord(item.id, invoice)} rate={rate} today={today} /> : null}
    </Card>
  )
}

function historyRecord(id: string, invoice: DashboardHistoryInvoice): InvoiceRecord {
  return {
    id,
    documentId: invoice.documentId,
    customer: invoice.customer,
    customerId: invoice.customerId || undefined,
    goods: invoice.goods,
    issued: invoice.issued,
    dueDate: invoice.dueDate,
    repaid: invoice.repaid,
    repaidOn: invoice.repaidOn,
    faceValue: invoice.faceValue,
    currency: invoice.currency,
    price: invoice.soldPrice,
    tenorFrom: invoice.soldDate,
    saleRate: invoice.saleRate,
    buckets: invoice.buckets,
    buyer: invoice.buyer,
  }
}

export function Stats({ stats, rate }: { stats: DashboardStats; rate: number | null }) {
  const profit = stats.profitLoss
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Stat
        as="div"
        padding="tile"
        label="Profit / loss"
        value={profit === null ? "—" : <MoneyGroup rows={stats.profitRows} rate={rate} signed />}
        hint="Realized on repaid invoices"
        tone={profit === null || profit === 0 ? "neutral" : profit > 0 ? "positive" : "negative"}
      />
      <Stat
        as="div"
        padding="tile"
        label="Volume"
        value={stats.volumeRows.length === 0 ? "0.00 USD" : <MoneyGroup rows={stats.volumeRows} rate={rate} />}
        hint="Sum of sold prices"
        tone="neutral"
      />
      <Stat as="div" padding="tile" tone="neutral" label="Positions" value={String(stats.positions)} hint="Open owned invoices" />
      <Stat
        as="div"
        padding="tile"
        label="Biggest win"
        value={stats.biggestWin === null ? "—" : <MoneyGroup rows={[stats.biggestWin]} rate={rate} signed />}
        hint="Largest realized gain"
        tone={stats.biggestWin !== null && stats.biggestWin.amount > 0 ? "positive" : "neutral"}
      />
      <Stat as="div" padding="tile" tone="neutral" label="Joined" value={formatJoined(stats.joined)} />
    </div>
  )
}
