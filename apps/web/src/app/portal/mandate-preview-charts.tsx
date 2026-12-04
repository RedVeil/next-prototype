import { formatAmount } from "./format"
import type { CountFace, CurrencySplit, FaceSplit, ProductSplit } from "./mandate-preview"

// A column under this share of the bar cannot hold a percent and a name.
const labelFloor = 0.12

const soldColor = "#8EBEF2"
const boughtColor = "#7EBE9A"
const limitColor = "#dc2626"

export const outcomeColors = {
  repaid: "#7EBE9A",
  overdue: "#E08B8B",
  current: "#8EBEF2",
} as const

const sharePalette = ["#8EBEF2", "#9A9AD4", "#7EBE9A", "#E0B15A", "#6AA8C9", "#C9A0D4", "#A3B18A", "#D4A574"]

function shareColor(index: number) {
  return sharePalette[index % sharePalette.length] ?? sharePalette[0]
}

export type ShareSegment = {
  key: string
  label: string
  value: number
  color: string
  detail?: string
}

export function VolumeBars({
  sold,
  bought,
  limitUsd,
  limitPercent,
}: {
  sold: { count: number; faceUsd: number }
  bought: { count: number; faceUsd: number }
  limitUsd: number | null
  limitPercent: number | null
}) {
  const top = Math.max(sold.faceUsd, bought.faceUsd, limitUsd ?? 0)
  const scale = top > 0 ? top : 1
  const limitHigh = limitUsd !== null && limitUsd / scale > 0.72
  const limitLabel =
    limitUsd === null
      ? null
      : `Limit ${formatAmount(limitUsd)} USD${
          limitPercent === null ? "" : ` (${formatAmount(limitPercent)}% of today's portfolio)`
        }`
  const description = [
    `Sold volume ${formatAmount(sold.faceUsd)} USD, ${invoiceCount(sold.count)}.`,
    `Could have bought ${formatAmount(bought.faceUsd)} USD, ${invoiceCount(bought.count)}.`,
    limitLabel ? `${limitLabel}.` : null,
  ]
    .filter(Boolean)
    .join(" ")

  return (
    <div>
      <p className="sr-only">{description}</p>
      <div aria-hidden="true" className={limitHigh ? "pt-12" : ""}>
        <div className="relative h-40">
          {limitUsd !== null ? (
            <>
              <div className="absolute inset-x-0 z-10 h-0.5" style={{ bottom: `${(limitUsd / scale) * 100}%`, background: limitColor }} />
              <div className="absolute right-0 z-10 mb-1 max-w-52" style={{ bottom: `${(limitUsd / scale) * 100}%` }}>
                <p className="bg-white/90 px-1 text-right text-xs leading-snug font-medium text-red-700">{limitLabel}</p>
              </div>
            </>
          ) : null}
          <div className="absolute inset-0 flex items-end gap-3">
            <Bar value={sold.faceUsd} scale={scale} color={soldColor} />
            <Bar value={bought.faceUsd} scale={scale} color={boughtColor} />
          </div>
        </div>
        <div className="mt-2 flex gap-3">
          <Caption amount={sold.faceUsd} label="Sold volume" count={sold.count} />
          <Caption amount={bought.faceUsd} label="Could have bought" count={bought.count} />
        </div>
      </div>
    </div>
  )
}

function Bar({ value, scale, color }: { value: number; scale: number; color: string }) {
  const height = value > 0 ? `${(value / scale) * 100}%` : "0%"
  return (
    <div className="flex h-full min-w-0 flex-1 items-end">
      <div className="w-full rounded-lg" style={{ height, background: color }} />
    </div>
  )
}

function Caption({ amount, label, count }: { amount: number; label: string; count: number }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium tabular-nums text-neutral-950">{formatAmount(amount)} USD</p>
      <p className="text-sm text-neutral-500">{label}</p>
      <p className="text-sm text-neutral-500">{invoiceCount(count)}</p>
    </div>
  )
}

function invoiceCount(count: number) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? "invoice" : "invoices"}`
}

export function ShareBar({ title, segments }: { title?: string; segments: ShareSegment[] }) {
  const shown = segments.filter((segment) => segment.value > 0)
  const total = shown.reduce((sum, segment) => sum + segment.value, 0)
  if (shown.length === 0 || total <= 0) return null
  const summary = shown
    .map((segment) => {
      const share = `${segment.label} ${percentLabel(segment.value, total)}`
      return segment.detail ? `${share}, ${segment.detail}` : share
    })
    .join(". ")

  return (
    <div>
      {title ? <h4 className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{title}</h4> : null}
      <p className="sr-only">{summary}</p>
      <div aria-hidden="true" className={title ? "mt-3" : ""}>
        <div className="flex gap-2">
          {shown.map((segment) => {
            const narrow = segment.value / total < labelFloor
            return (
              <div key={segment.key} className="min-w-0 overflow-hidden" style={{ flexGrow: segment.value, flexBasis: 0 }}>
                {narrow ? null : (
                  <div title={segment.detail ? `${segment.label}. ${segment.detail}` : segment.label}>
                    <p className="text-3xl leading-none font-bold tracking-tight text-neutral-950 tabular-nums">
                      {percentLabel(segment.value, total)}
                    </p>
                    <p className="mt-1 line-clamp-2 text-sm leading-snug text-neutral-500">{segment.label}</p>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div className="mt-4 flex h-9 gap-2">
          {shown.map((segment) => (
            <div
              key={segment.key}
              title={segment.detail ? `${segment.label}, ${percentLabel(segment.value, total)}. ${segment.detail}` : `${segment.label}, ${percentLabel(segment.value, total)}`}
              className="min-w-1 rounded-lg"
              style={{ flexGrow: segment.value, flexBasis: 0, background: segment.color }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function percentLabel(value: number, total: number) {
  const pct = (value / total) * 100
  if (pct > 0 && pct < 0.5) return "<1%"
  return `${Math.round(pct)}%`
}

export function OutcomeShare({
  repaid,
  overdue,
  current,
}: {
  repaid: CountFace
  overdue: CountFace
  current: CountFace
}) {
  return (
    <ShareBar
      segments={[
        { key: "repaid", label: "Repaid", value: repaid.faceUsd, color: outcomeColors.repaid, detail: faceDetail(repaid) },
        { key: "overdue", label: "Overdue", value: overdue.faceUsd, color: outcomeColors.overdue, detail: faceDetail(overdue) },
        { key: "current", label: "Not yet due", value: current.faceUsd, color: outcomeColors.current, detail: faceDetail(current) },
      ]}
    />
  )
}

export function FaceShare({ title, rows }: { title: string; rows: FaceSplit[] }) {
  return (
    <ShareBar
      title={title}
      segments={rows
        .filter((row) => row.faceUsd > 0)
        .map((row, index) => ({
          key: row.id,
          label: row.name,
          value: row.faceUsd,
          color: shareColor(index),
          detail: `${row.count.toLocaleString("en-US")} · ${formatAmount(row.faceUsd)} USD`,
        }))}
    />
  )
}

export function CurrencyShare({ rows }: { rows: CurrencySplit[] }) {
  return (
    <ShareBar
      title="Currencies"
      segments={rows
        .filter((row) => row.faceUsd > 0)
        .map((row, index) => ({
          key: row.currency,
          label: row.currency,
          value: row.faceUsd,
          color: shareColor(index),
          detail: `${row.count.toLocaleString("en-US")} · ${formatAmount(row.face)} ${row.currency} · ${formatAmount(row.faceUsd)} USD`,
        }))}
    />
  )
}

export function ProductShares({ rows }: { rows: ProductSplit[] }) {
  if (rows.length === 0) return <p className="text-sm text-neutral-500">No product lines.</p>
  const groups = new Map<string, ProductSplit[]>()
  for (const row of rows) {
    const list = groups.get(row.unit) ?? []
    list.push(row)
    groups.set(row.unit, list)
  }
  const units = [...groups.entries()]
  return (
    <div className="grid gap-6">
      {units.map(([unit, group]) => (
        <ShareBar
          key={unit}
          title={units.length === 1 ? "Products" : `Products · ${unit}`}
          segments={group
            .filter((row) => row.amount > 0)
            .map((row, index) => ({
              key: `${row.product}::${row.unit}`,
              label: row.product,
              value: row.amount,
              color: shareColor(index),
              detail: `${row.invoices.toLocaleString("en-US")} · ${formatAmount(row.amount)} ${row.unit}`,
            }))}
        />
      ))}
    </div>
  )
}

function faceDetail(count: CountFace) {
  return `${count.count.toLocaleString("en-US")} · ${formatAmount(count.faceUsd)} USD`
}
