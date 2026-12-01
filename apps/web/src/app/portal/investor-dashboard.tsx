"use client"

import { type ReactNode } from "react"
import { formatApr, formatJoined, formatWhen } from "./format"
import { MoneyGroup } from "./money-value"
import type { DashboardBucket, DashboardHistoryItem, DashboardPosition, DashboardStats } from "./investor-data"

const HISTORY_LABEL: Record<DashboardHistoryItem["type"], string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  purchase: "Bought invoice",
  sale: "Sold invoice",
  repayment: "Repayment",
}

function statusTone(status: string): "positive" | "warning" | "danger" | "neutral" {
  if (status === "repaid" || status === "open" || status === "active" || status === "recorded" || status === "bought" || status === "sold") {
    return "positive"
  }
  if (status === "failed" || status === "declined") return "danger"
  if (status === "paused" || status === "pending") return "warning"
  return "neutral"
}

export function Buckets({
  buckets,
  onCreate,
  onEdit,
  onDelete,
  onStatus,
}: {
  buckets: DashboardBucket[]
  onCreate: () => void
  onEdit: (bucket: DashboardBucket) => void
  onDelete: (id: string) => void
  onStatus: (id: string, status: "active" | "paused") => Promise<void>
}) {
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <p className="text-sm text-neutral-500">Standing mandates stored for this investor.</p>
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex h-9 items-center rounded-md bg-neutral-900 px-3 text-sm font-medium text-white"
        >
          Create Bucket
        </button>
      </div>
      <ul className="mt-4 space-y-3">
        {buckets.length === 0 ? <li className="text-sm text-neutral-500">No buckets yet.</li> : null}
        {buckets.map((bucket) => (
          <li key={bucket.id} className="rounded-lg border border-border bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">{bucket.name}</p>
                <p className="mt-1 text-sm text-neutral-500">
                  APR {formatApr(bucket.apr)} · risk {bucket.riskLow}–{bucket.riskHigh} · and
                </p>
              </div>
              <StatusBadge tone={bucket.status === "active" ? "positive" : "warning"}>{bucket.status}</StatusBadge>
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              <button type="button" className="underline" onClick={() => onEdit(bucket)}>
                Edit
              </button>
              <button
                type="button"
                className="underline"
                onClick={() => onStatus(bucket.id, bucket.status === "active" ? "paused" : "active")}
              >
                {bucket.status === "active" ? "Pause" : "Activate"}
              </button>
              <button type="button" className="underline" onClick={() => onDelete(bucket.id)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Positions({ positions, rate }: { positions: DashboardPosition[] | undefined; rate: number | null }) {
  const rows = positions ?? []
  if (rows.length === 0) return <p className="text-sm text-neutral-500">No owned invoices.</p>
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-white">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b border-border text-xs tracking-wide text-neutral-500 uppercase">
          <tr>
            <th className="px-4 py-3 font-medium">Buyer</th>
            <th className="px-4 py-3 font-medium">Bucket</th>
            <th className="px-4 py-3 font-medium">Face</th>
            <th className="px-4 py-3 font-medium">Sold</th>
            <th className="px-4 py-3 font-medium">Due</th>
            <th className="px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((position) => (
            <tr key={position.id} className="border-b border-border last:border-0">
              <td className="px-4 py-3 font-medium">{position.buyerName}</td>
              <td className="px-4 py-3">{position.bucketName}</td>
              <td className="px-4 py-3 tabular-nums">
                <MoneyGroup rows={[{ amount: position.faceValue, currency: position.currency }]} rate={rate} compact />
              </td>
              <td className="px-4 py-3 tabular-nums">
                {position.soldPrice === null ? (
                  "—"
                ) : (
                  <MoneyGroup rows={[{ amount: position.soldPrice, currency: position.currency }]} rate={rate} compact />
                )}
              </td>
              <td className="px-4 py-3">{formatWhen(position.dueDate)}</td>
              <td className="px-4 py-3">
                <StatusBadge tone={statusTone(position.status)}>{position.status}</StatusBadge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function History({ items, rate }: { items: DashboardHistoryItem[]; rate: number | null }) {
  if (items.length === 0) {
    return <p className="text-sm text-neutral-500">No deposits, withdrawals, purchases, sales, or repayments yet.</p>
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-white p-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{HISTORY_LABEL[item.type]}</p>
              <StatusBadge tone={statusTone(item.status)}>{item.status}</StatusBadge>
            </div>
            <p className="mt-1 text-sm text-neutral-500">{item.detail}</p>
            <p className="mt-1 text-xs text-neutral-500">{formatWhen(item.at)}</p>
          </div>
          <div className="text-sm font-semibold tabular-nums">
            {item.amount === null ? "—" : <MoneyGroup rows={[{ amount: item.amount, currency: item.unit }]} rate={rate} compact />}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function Stats({ stats, rate }: { stats: DashboardStats; rate: number | null }) {
  const profit = stats.profitLoss
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <StatTile
        label="Profit / loss"
        value={profit === null ? "—" : <MoneyGroup rows={stats.profitRows} rate={rate} signed />}
        hint="Realized on repaid invoices"
        tone={profit === null || profit === 0 ? "neutral" : profit > 0 ? "positive" : "negative"}
      />
      <StatTile
        label="Volume"
        value={stats.volumeRows.length === 0 ? "0.00 USD" : <MoneyGroup rows={stats.volumeRows} rate={rate} />}
        hint="Sum of sold prices"
      />
      <StatTile label="Positions" value={String(stats.positions)} hint="Open owned invoices" />
      <StatTile
        label="Biggest win"
        value={stats.biggestWin === null ? "—" : <MoneyGroup rows={[stats.biggestWin]} rate={rate} signed />}
        hint="Largest realized gain"
        tone={stats.biggestWin !== null && stats.biggestWin.amount > 0 ? "positive" : "neutral"}
      />
      <StatTile label="Joined" value={formatJoined(stats.joined)} />
    </div>
  )
}

function StatTile({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string
  value: ReactNode
  hint?: string
  tone?: "neutral" | "positive" | "negative"
}) {
  const color = tone === "positive" ? "text-emerald-700" : tone === "negative" ? "text-red-700" : "text-neutral-900"
  return (
    <div className="rounded-lg border border-border bg-white px-5 py-4">
      <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
      <div className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${color}`}>{value}</div>
      {hint ? <p className="mt-1 text-xs text-neutral-500">{hint}</p> : null}
    </div>
  )
}

function StatusBadge({ tone, children }: { tone: "positive" | "warning" | "danger" | "neutral"; children: string }) {
  const color =
    tone === "positive"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "warning"
        ? "bg-amber-50 text-amber-700"
        : tone === "danger"
          ? "bg-red-50 text-red-700"
          : "bg-neutral-100 text-neutral-600"
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>{children}</span>
}
