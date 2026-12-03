"use client"

import { Card } from "@/app/ui/card"
import { Stat } from "@/app/ui/stat"
import { formatAmount, formatApr, formatDateOnly } from "./format"
import { MoneyGroup } from "./money-value"
import { type AmountBin, type CapacityLevel, type InvoiceStats, type MonthAmount, type RiskBar, type RiskBin, type SoldDay } from "./market-stats"

export function joinList(values: string[]) {
  const cleaned = values.map((value) => value.trim()).filter(Boolean)
  return cleaned.length > 0 ? cleaned.join(", ") : "—"
}

function FaceValue({ stats, pick }: { stats: InvoiceStats; pick: "sum" | "average" | "median" }) {
  if (pick !== "sum" && stats.count === 0) return <span>—</span>
  const usd = stats.usd?.[pick] ?? null
  return (
    <span className="block">
      <span className="block">{usd === null ? "—" : `${formatAmount(usd)} USD`}</span>
      {stats.face.some((row) => row.currency.trim().toUpperCase() !== "USD") ? (
        <span className="mt-1 block text-sm font-normal tracking-normal text-neutral-500">
          {stats.face.map((row) => `${formatAmount(row[pick])} ${row.currency.trim().toUpperCase() || row.currency}`).join(" · ")}
        </span>
      ) : null}
    </span>
  )
}

export function formatDays(value: number | null) {
  if (value === null) return "—"
  const text = value.toLocaleString("en-US", { maximumFractionDigits: 1 })
  return `${text} days`
}

export function formatScore(value: number | null) {
  if (value === null) return "—"
  return value.toLocaleString("en-US", { maximumFractionDigits: 1 })
}

export function formatUsd(value: number | null) {
  if (value === null) return "—"
  return `${formatAmount(value)} USD`
}

export function CapacityChart({
  levels,
  cleared = [],
  label,
  mark,
}: {
  levels: CapacityLevel[]
  cleared?: CapacityLevel[]
  label: string
  mark?: number | null
}) {
  const aprs = [...new Set([...levels.map((level) => level.apr), ...cleared.map((level) => level.apr)])].sort((left, right) => left - right)
  const total = levels[levels.length - 1]?.cumulative ?? 0
  const invoiceSum = mark !== null && mark !== undefined && Number.isFinite(mark) && mark > 0 ? mark : null
  const clearedMax = cleared.reduce((peak, level) => Math.max(peak, level.amount), 0)
  if (aprs.length === 0 || (total <= 0 && clearedMax <= 0)) return null
  const capacity = new Map(levels.map((level) => [level.apr, level]))
  const sold = new Map(cleared.map((level) => [level.apr, level.amount]))
  const width = 640
  const height = 220
  const pad = { l: 76, r: 16, t: 16, b: 36 }
  const plotW = width - pad.l - pad.r
  const plotH = height - pad.t - pad.b
  const ceiling = Math.max(total, clearedMax, invoiceSum ?? 0, 1)
  const slot = plotW / aprs.length
  const barW = Math.min(48, Math.max(8, slot * 0.62))
  const ticks = [ceiling, ceiling / 2, 0]
  const labelEvery = Math.max(1, Math.ceil(aprs.length / 10))

  function yAt(value: number) {
    return pad.t + ((ceiling - value) / ceiling) * plotH
  }

  function barX(index: number) {
    return pad.l + slot * index + (slot - barW) / 2
  }

  const base = pad.t + plotH
  const clearedLine = aprs.flatMap((apr, index) => {
    const amount = sold.get(apr)
    if (amount === undefined) return []
    return [`${barX(index) + barW / 2},${yAt(amount)}`]
  })

  return (
    <Card padding="md" className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
        <p className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
          {total > 0 ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm bg-neutral-900" />
                At this APR
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm bg-neutral-300" />
                Lower APRs
              </span>
            </>
          ) : null}
          {clearedMax > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 bg-teal-700" />
              Cleared at this APR
            </span>
          ) : null}
          {invoiceSum !== null ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-3.5 bg-red-700" />
              Eligible invoices
            </span>
          ) : null}
        </p>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-52 w-full" role="img" aria-label={label}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={yAt(tick)} y2={yAt(tick)} stroke="#e7e5e4" strokeWidth="1" />
            <text x={pad.l - 8} y={yAt(tick) + 4} textAnchor="end" fill="#737373" fontSize="11">
              {formatAmount(tick)}
            </text>
          </g>
        ))}
        {aprs.map((apr, index) => {
          const level = capacity.get(apr)
          const x = barX(index)
          const showLabel = index % labelEvery === 0 || index === aprs.length - 1
          const clearedAmount = sold.get(apr)
          return (
            <g key={apr}>
              {level ? (
                <>
                  <title>
                    {`${formatApr(level.apr)} · ${formatUsd(level.amount)} at this APR · ${formatUsd(level.cumulative)} total${clearedAmount === undefined ? "" : ` · ${formatUsd(clearedAmount)} cleared`}`}
                  </title>
                  {level.cumulative - level.amount > 0 ? (
                    <rect x={x} y={yAt(level.cumulative - level.amount)} width={barW} height={Math.max(base - yAt(level.cumulative - level.amount), 0)} fill="#d6d3d1" />
                  ) : null}
                  <rect x={x} y={yAt(level.cumulative)} width={barW} height={Math.max(yAt(level.cumulative - level.amount) - yAt(level.cumulative), 1)} rx={level.cumulative - level.amount > 0 ? 0 : 2} fill="#171717" />
                </>
              ) : clearedAmount !== undefined ? (
                <title>{`${formatApr(apr)} · ${formatUsd(clearedAmount)} cleared`}</title>
              ) : null}
              {showLabel ? (
                <text x={x + barW / 2} y={height - 10} textAnchor="middle" fill="#737373" fontSize="11">
                  {formatApr(apr)}
                </text>
              ) : null}
            </g>
          )
        })}
        {clearedLine.length > 0 ? (
          <g>
            {clearedLine.length > 1 ? <polyline points={clearedLine.join(" ")} fill="none" stroke="#0f766e" strokeWidth="2" /> : null}
            {aprs.map((apr, index) => {
              const amount = sold.get(apr)
              if (amount === undefined) return null
              return <circle key={apr} cx={barX(index) + barW / 2} cy={yAt(amount)} r="3" fill="#0f766e" />
            })}
          </g>
        ) : null}
        {invoiceSum !== null ? (
          <g>
            <title>{`Eligible invoices · ${formatUsd(invoiceSum)}`}</title>
            <line
              x1={pad.l}
              x2={width - pad.r}
              y1={yAt(invoiceSum)}
              y2={yAt(invoiceSum)}
              stroke="#b91c1c"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <text
              x={width - pad.r}
              y={yAt(invoiceSum) < pad.t + 14 ? yAt(invoiceSum) + 14 : yAt(invoiceSum) - 6}
              textAnchor="end"
              fill="#b91c1c"
              fontSize="11"
            >
              {formatAmount(invoiceSum)}
            </text>
          </g>
        ) : null}
      </svg>
    </Card>
  )
}

function AmountBars({
  points,
  label,
  eachTick,
  onPick,
}: {
  points: { id: string; amount: number; tick: string }[]
  label: string
  eachTick: boolean
  onPick?: (id: string) => void
}) {
  if (points.length === 0) return null
  const width = 640
  const height = 220
  const pad = { l: 76, r: 16, t: 28, b: 36 }
  const plotW = width - pad.l - pad.r
  const plotH = height - pad.t - pad.b
  const max = Math.max(...points.map((point) => point.amount))
  const ceiling = max > 0 ? max : 1
  const slot = plotW / points.length
  const barW = Math.min(36, Math.max(4, slot * 0.62))
  const ticks = [ceiling, ceiling / 2, 0]
  const labelEvery = eachTick ? Math.max(1, Math.ceil(points.length / 10)) : points.length

  function yAt(value: number) {
    return pad.t + ((ceiling - value) / ceiling) * plotH
  }

  function barX(index: number) {
    return pad.l + slot * index + (slot - barW) / 2
  }

  return (
    <Card padding="md" className="mt-4">
      <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-52 w-full" role="img" aria-label={label}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={width - pad.r} y1={yAt(tick)} y2={yAt(tick)} stroke="#e7e5e4" strokeWidth="1" />
            <text x={pad.l - 8} y={yAt(tick) + 4} textAnchor="end" fill="#737373" fontSize="11">
              {formatAmount(tick)}
            </text>
          </g>
        ))}
        {points.map((point, index) => {
          const x = barX(index)
          const y = yAt(point.amount)
          const showTick = eachTick && (index % labelEvery === 0 || index === points.length - 1)
          return (
            <g key={point.id}>
              <title>{`${point.tick} · ${formatUsd(point.amount)}`}</title>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(pad.t + plotH - y, 1)}
                rx="2"
                fill="#171717"
                className={onPick ? "cursor-pointer" : undefined}
                onClick={onPick ? () => onPick(point.id) : undefined}
              />
              {showTick ? (
                <text x={x + barW / 2} y={height - 10} textAnchor="middle" fill="#737373" fontSize="11">
                  {point.tick}
                </text>
              ) : null}
            </g>
          )
        })}
        {eachTick ? null : points.length === 1 ? (
          <text x={barX(0) + barW / 2} y={height - 10} textAnchor="middle" fill="#737373" fontSize="11">
            {points[0]?.tick}
          </text>
        ) : (
          <>
            <text x={barX(0)} y={height - 10} textAnchor="start" fill="#737373" fontSize="11">
              {points[0]?.tick}
            </text>
            <text x={barX(points.length - 1) + barW} y={height - 10} textAnchor="end" fill="#737373" fontSize="11">
              {points[points.length - 1]?.tick}
            </text>
          </>
        )}
      </svg>
    </Card>
  )
}

export function AmountByDayChart({ points, label }: { points: SoldDay[]; label: string }) {
  return (
    <AmountBars
      label={label}
      eachTick={false}
      points={points.map((point) => ({ id: point.date, amount: point.amount, tick: formatDateOnly(point.date) }))}
    />
  )
}

export function FaceByRiskChart({ points }: { points: RiskBar[] }) {
  return (
    <AmountBars
      label="Face value by risk"
      eachTick
      points={points.map((point) => ({ id: String(point.score), amount: point.amount, tick: formatScore(point.score) }))}
    />
  )
}

function formatMonth(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) return month
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  return new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).format(date)
}

export function MonthAmountChart({ points, label }: { points: MonthAmount[]; label: string }) {
  if (points.length === 0) return null
  return (
    <AmountBars
      label={label}
      eachTick={points.length <= 12}
      points={points.map((point) => ({ id: point.month, amount: point.amount, tick: formatMonth(point.month) }))}
    />
  )
}

export function RiskBinChart({ bins, onPick }: { bins: RiskBin[]; onPick: (low: number, high: number) => void }) {
  return (
    <AmountBars
      label="Face value by risk"
      eachTick
      onPick={(id) => {
        const [low, high] = id.split(":").map(Number)
        if (Number.isInteger(low) && Number.isInteger(high)) onPick(low, high)
      }}
      points={bins.map((bin) => ({ id: `${bin.low}:${bin.high}`, amount: bin.amount, tick: formatScore(bin.low) }))}
    />
  )
}

export function AmountBinChart({
  bins,
  label,
  tick,
}: {
  bins: AmountBin[]
  label: string
  tick: (value: number) => string
}) {
  const usable = bins.filter((bin) => bin.amount > 0)
  if (usable.length === 0) return null
  return (
    <AmountBars
      label={label}
      eachTick
      points={usable.map((bin, index) => ({ id: String(index), amount: bin.amount, tick: tick(bin.start) }))}
    />
  )
}

export function InvoiceStatsGrid({ stats }: { stats: InvoiceStats }) {
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Invoices" value={new Intl.NumberFormat("en-US").format(stats.count)} />
      <Stat label="Total face value" value={<FaceValue stats={stats} pick="sum" />} />
      <Stat label="Average face value" value={<FaceValue stats={stats} pick="average" />} />
      <Stat label="Median face value" value={<FaceValue stats={stats} pick="median" />} />
      <Stat label="Average tenor" value={formatDays(stats.averageTenor)} />
      <Stat label="Median tenor" value={formatDays(stats.medianTenor)} />
      <Stat label="Average risk" value={formatScore(stats.averageRisk)} />
      <Stat label="Median risk" value={formatScore(stats.medianRisk)} />
    </div>
  )
}
