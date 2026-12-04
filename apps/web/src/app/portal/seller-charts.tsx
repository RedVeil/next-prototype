"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card } from "@/app/ui/card"
import { formatAmount, formatApr, formatAxisAmount, formatDateOnly } from "./format"
import { formatDays, formatUsd } from "./market-present"
import { chartCategories, chartPalette } from "../chart-palette"
import { rateHistogram, type MonthStack, type RoleBook, type RoleLensGroup } from "./company-stats"

const BLUE = chartPalette.blue
const GREEN = chartPalette.green
const AMBER = chartPalette.amber
const STONE = chartPalette.stone
const ROSE = chartPalette.rose
const GRID = "#e7e5e4"
const TICK = { fill: "#737373", fontSize: 11 }
const BAR_RADIUS = 4
const chartTitle = "text-sm font-semibold tracking-wide text-neutral-900 uppercase"
const sectionLabel = "text-xs font-medium tracking-wide text-neutral-500 uppercase"
const AXIS_WIDTH = 72
const CHART_MARGIN = { top: 8, right: 8, left: 8, bottom: 0 }
const PLOT_INSET = { left: CHART_MARGIN.left + AXIS_WIDTH, right: CHART_MARGIN.right }
// Bought invoices stay green and cash stays blue, matching the portfolio bar.
const CATEGORIES = chartCategories

export function SellerCharts({
  book,
  parties,
  currencies,
  products,
  selectedCurrencies,
  selectedProducts,
  onToggle,
}: {
  book: RoleBook
  parties: { label: string; group: "seller" | "obligor"; book: RoleBook; selected: string[] }[]
  currencies: RoleBook
  products: RoleBook
  selectedCurrencies: string[]
  selectedProducts: string[]
  onToggle: (group: RoleLensGroup, id: string) => void
}) {
  const unsold = Math.max(0, Math.round((book.originated.face - book.sold.face) * 100) / 100)
  const buyer = book.kind === "buyer"
  const currencyBook = currencies
  const productBook = products
  return (
    <>
      <div className={buyer ? "mt-8" : "mt-8 grid gap-4 lg:grid-cols-2"}>
        {buyer ? null : (
          <FacePie
            label="Issued face value"
            empty="No convertible face value."
            slices={[
              { id: "sold", label: "Sold", amount: book.sold.face, color: GREEN },
              { id: "unsold", label: "Not sold", amount: unsold, color: STONE },
            ]}
          />
        )}
        <FacePie
          label={buyer ? "Bought invoices" : "Sold invoices"}
          empty={buyer ? "No bought invoices." : "No sold invoices."}
          slices={[
            { id: "future", label: "Due in future", amount: book.partition.soldCurrent.face, color: GREEN },
            { id: "paid", label: "Paid", amount: book.partition.soldRepaid.face, color: BLUE },
            { id: "overdue", label: "Overdue", amount: book.partition.soldOverdue.face, color: ROSE },
          ]}
        />
      </div>
      <div className="mt-4">
        {book.kind === "buyer" ? (
          book.boughtRepaid.length === 0 ? (
            <p className="text-sm text-neutral-600">No bought or repaid invoices.</p>
          ) : (
            <DailyLines
              label="Bought and repaid"
              rows={book.boughtRepaid.map((point) => ({
                date: point.date,
                bought: point.bought,
                repaid: point.repaid,
              }))}
              series={[
                { key: "bought", label: "Bought", color: GREEN },
                { key: "repaid", label: "Repaid", color: BLUE },
              ]}
            />
          )
        ) : book.issuedSold.length === 0 ? (
          <p className="text-sm text-neutral-600">No convertible face value.</p>
        ) : (
          <DailyLines
            label="Issued, sold, and proceeds"
            rows={book.issuedSold.map((point) => ({
              date: point.date,
              issued: point.issued,
              sold: point.sold,
              proceeds: point.proceeds,
            }))}
            series={[
              { key: "issued", label: "Issued", color: BLUE },
              { key: "sold", label: "Sold", color: GREEN },
              { key: "proceeds", label: "Proceeds", color: AMBER },
            ]}
          />
        )}
      </div>
      {parties.map((party) => (
        <ShareMonth
          key={party.group}
          label={party.label}
          stack={party.group === "seller" ? party.book.concentration.byMonth.sellers : party.book.concentration.byMonth.obligors}
          formatValue={formatUsd}
          selected={party.selected}
          onToggle={(id) => onToggle(party.group, id)}
        />
      ))}
      <ShareMonth
        label="Currencies"
        stack={currencyBook.concentration.byMonth.currencies}
        formatValue={formatAmount}
        selected={selectedCurrencies}
        onToggle={(id) => onToggle("currency", id)}
      />
      <ShareMonth
        label="Products"
        stack={productBook.concentration.byMonth.products}
        formatValue={formatAmount}
        selected={selectedProducts}
        onToggle={(id) => onToggle("product", id)}
      />
      <RateHistogram label="Cleared APR" samples={book.clearedSales.flatMap((sale) => (sale.apr === null ? [] : [{ rate: sale.apr, face: sale.face }]))} />
      <RateHistogram label="Discount" samples={book.clearedSales.map((sale) => ({ rate: sale.discount, face: sale.face }))} />
      <DayHistograms book={book} />
    </>
  )
}

function FacePie({
  label,
  empty,
  slices,
}: {
  label: string
  empty: string
  slices: { id: string; label: string; amount: number; color: string }[]
}) {
  const shown = slices.filter((slice) => slice.amount > 0)
  return (
    <Card padding="md">
      <p className={chartTitle}>{label}</p>
      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-600">{empty}</p>
      ) : (
        <ShareBar slices={shown} />
      )}
      {shown.length === 0 ? null : (
        <Legend
          items={shown.map((slice) => ({
            id: slice.id,
            label: slice.label,
            color: slice.color,
            swatch: "bar",
          }))}
        />
      )}
    </Card>
  )
}

export function DailyLines({
  label,
  rows,
  series,
  allowOwnScale = false,
  allowCumulative = true,
  initialResolution = "day",
  initialCumulative = true,
  formatValue = formatUsd,
}: {
  label: string
  rows: Record<string, string | number | null>[]
  series: { key: string; label: string; color: string }[]
  allowOwnScale?: boolean
  allowCumulative?: boolean
  initialResolution?: Resolution
  initialCumulative?: boolean
  formatValue?: (value: number) => string
}) {
  const [resolution, setResolution] = useState<Resolution>(initialResolution)
  const [cumulative, setCumulative] = useState(initialCumulative)
  const [ownScale, setOwnScale] = useState(false)
  const keys = series.map((item) => item.key)
  const bucketed = bucketRows(rows, keys, resolution)
  const totaled = cumulative ? runningTotal(bucketed, keys) : bucketed
  const points = ownScale ? normalizeRows(totaled, keys) : totaled
  return (
    <Card padding="md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={chartTitle}>{label}</p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border p-0.5">
            {RESOLUTIONS.map((item) => (
              <ScaleButton key={item.id} label={item.label} pressed={resolution === item.id} onClick={() => setResolution(item.id)} />
            ))}
          </div>
          {allowCumulative ? (
            <div className="flex rounded-md border border-border p-0.5">
              <ScaleButton label="Period" pressed={!cumulative} onClick={() => setCumulative(false)} />
              <ScaleButton label="Cumulative" pressed={cumulative} onClick={() => setCumulative(true)} />
            </div>
          ) : null}
          {allowOwnScale ? (
            <div className="flex rounded-md border border-border p-0.5">
              <ScaleButton label="Shared scale" pressed={!ownScale} onClick={() => setOwnScale(false)} />
              <ScaleButton label="Own scale" pressed={ownScale} onClick={() => setOwnScale(true)} />
            </div>
          ) : null}
        </div>
      </div>
      <div className="mt-3 h-52 w-full">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 208 }}>
          <LineChart data={points} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis
              dataKey="date"
              tick={TICK}
              tickFormatter={(value) => periodLabel(String(value))}
              interval={points.length > 12 ? "preserveStartEnd" : 0}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={TICK}
              tickFormatter={(value) => (ownScale ? formatApr(Number(value)) : formatAxisAmount(Number(value)))}
              width={72}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              formatter={(value, name, item) => {
                const key = pointKey(item)
                const raw = key ? pointPayload(item)[`${key}__raw`] : undefined
                const shown = ownScale && typeof raw === "number" ? raw : asNumber(value)
                return [formatValue(shown), String(name)]
              }}
              labelFormatter={(value) => periodLabel(String(value))}
              contentStyle={tooltipStyle}
            />
            {series.map((item) => (
              <Line key={item.key} type="stepAfter" dataKey={item.key} name={item.label} stroke={item.color} strokeWidth={2} dot={false} connectNulls={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={series.map((item) => ({ label: item.label, color: item.color, swatch: "line" }))} />
    </Card>
  )
}

function normalizeRows(rows: Record<string, string | number | null>[], keys: string[]) {
  const maxes: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]))
  for (const row of rows) {
    for (const key of keys) maxes[key] = Math.max(maxes[key], Number(row[key] ?? 0))
  }
  return rows.map((row) => {
    const next: Record<string, string | number | null> = { ...row }
    for (const key of keys) {
      const raw = Number(row[key] ?? 0)
      next[`${key}__raw`] = Number.isFinite(raw) ? raw : 0
      next[key] = maxes[key] > 0 && Number.isFinite(raw) ? raw / maxes[key] : 0
    }
    return next
  })
}

function pointKey(item: unknown) {
  if (!item || typeof item !== "object" || !("dataKey" in item)) return ""
  return typeof item.dataKey === "string" ? item.dataKey : ""
}

function pointPayload(item: unknown) {
  if (!item || typeof item !== "object" || !("payload" in item) || !item.payload || typeof item.payload !== "object") return {}
  return item.payload as Record<string, unknown>
}

function ScaleButton({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded px-2 py-1 text-xs ${pressed ? "bg-neutral-100 font-medium text-neutral-900" : "text-neutral-400"}`}
    >
      {label}
    </button>
  )
}

function runningTotal(rows: Record<string, string | number | null>[], keys: string[]) {
  const totals: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]))
  return rows.map((row) => {
    const next: Record<string, string | number | null> = { ...row }
    for (const key of keys) {
      const value = Number(row[key] ?? 0)
      totals[key] = Math.round((totals[key] + (Number.isFinite(value) ? value : 0)) * 100) / 100
      next[key] = totals[key]
    }
    return next
  })
}

const RESOLUTIONS = [
  { id: "day", label: "Day" },
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "year", label: "Year" },
] as const

type Resolution = (typeof RESOLUTIONS)[number]["id"]

function bucketRows(rows: Record<string, string | number | null>[], keys: string[], resolution: Resolution) {
  if (resolution === "day") return rows
  const order: string[] = []
  const sums = new Map<string, Record<string, number>>()
  for (const row of rows) {
    const bucket = bucketKey(String(row.date), resolution)
    let current = sums.get(bucket)
    if (!current) {
      current = Object.fromEntries(keys.map((key) => [key, 0]))
      sums.set(bucket, current)
      order.push(bucket)
    }
    for (const key of keys) current[key] = Math.round((current[key] + Number(row[key] ?? 0)) * 100) / 100
  }
  return order.map((bucket) => ({ date: bucket, ...sums.get(bucket) }))
}

function bucketKey(date: string, resolution: Resolution) {
  const [year, month] = date.split("-")
  if (resolution === "year") return year ?? date
  if (resolution === "month") return `${year}-${month}`
  const quarter = Math.floor((Number(month) - 1) / 3) + 1
  return `${year}-Q${quarter}`
}

function periodLabel(value: string) {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return formatDateOnly(value)
  if (/^\d{4}-\d{2}$/.test(value)) return formatMonth(value)
  const quarter = /^(\d{4})-Q([1-4])$/.exec(value)
  if (quarter) return `Q${quarter[2]} ${quarter[1]}`
  return value
}

function RateHistogram({ label, samples }: { label: string; samples: { rate: number; face: number }[] }) {
  return (
    <FaceHistogram
      label={label}
      className="mt-4"
      samples={samples}
      formatTick={(value) => formatApr(value)}
      formatRange={(start, end) => (start === end ? formatApr(start) : `${formatApr(start)}–${formatApr(end)}`)}
    />
  )
}

function DayHistograms({ book }: { book: RoleBook }) {
  const buyer = book.kind === "buyer"
  const charts = [
    { label: buyer ? "Not bought" : "Unsold age", samples: book.speed.unsoldAge.samples },
    { label: "Contractual tenor", samples: book.tenor.contractual.samples },
    { label: buyer ? "Tenor at purchase" : "Tenor at sale", samples: book.tenor.atSale.samples },
    { label: "Remaining tenor", samples: book.tenor.remaining.samples },
  ].filter((chart) => chart.samples.some((sample) => sample.face > 0))
  if (charts.length === 0) return null
  return (
    <>
      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        {charts.map((chart) => (
          <DayHistogram key={chart.label} label={chart.label} samples={chart.samples} />
        ))}
      </div>
    </>
  )
}

function DayHistogram({ label, samples }: { label: string; samples: { days: number; face: number }[] }) {
  return (
    <FaceHistogram
      label={label}
      samples={samples.map((sample) => ({ rate: sample.days, face: sample.face }))}
      formatTick={(value) => value.toLocaleString("en-US", { maximumFractionDigits: 0 })}
      formatRange={(start, end) => (start === end ? formatDays(start) : `${formatDays(start)}–${formatDays(end)}`)}
    />
  )
}

function FaceHistogram({
  label,
  samples,
  formatTick,
  formatRange,
  className = "",
}: {
  label: string
  samples: { rate: number; face: number }[]
  formatTick: (value: number) => string
  formatRange: (start: number, end: number) => string
  className?: string
}) {
  const bins = rateHistogram(samples)
  if (bins.length === 0 || bins.every((bin) => bin.face <= 0)) return null
  const points = bins.map((bin, index) => ({
    id: String(index),
    label: formatTick(bin.start),
    range: formatRange(bin.start, bin.end),
    face: bin.face,
  }))
  return (
    <Card padding="md" className={className}>
      <p className={chartTitle}>{label}</p>
      <div className="mt-3 h-52 w-full">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 208 }}>
          <BarChart data={points} margin={CHART_MARGIN}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" tick={TICK} interval={0} axisLine={false} tickLine={false} />
            <YAxis tick={TICK} tickFormatter={(value) => formatAxisAmount(Number(value))} width={AXIS_WIDTH} axisLine={false} tickLine={false} />
            <Tooltip formatter={(_value, _name, item) => [formatUsd(asNumber(item.payload?.face)), binRange(item)]} contentStyle={tooltipStyle} />
            <Bar dataKey="face" name={label} fill={BLUE} radius={[BAR_RADIUS, BAR_RADIUS, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

function binRange(item: { payload?: { range?: string } }) {
  return item.payload?.range ?? ""
}

function ShareMonth({
  label,
  stack,
  formatValue,
  selected = [],
  onToggle,
}: {
  label: string
  stack: MonthStack
  formatValue: (value: number) => string
  selected?: string[]
  onToggle?: (id: string) => void
}) {
  const slices = stack.series
    .map((series) => ({
      ...series,
      amount: stack.months.reduce((total, month) => total + (month.values[series.key] ?? 0), 0),
    }))
    .filter((slice) => slice.amount > 0)
  if (slices.length === 0) return null
  const color = new Map(slices.map((slice, index) => [slice.key, CATEGORIES[index % CATEGORIES.length]]))
  const points = stack.months.map((month) => ({ month: month.month, ...month.values }))
  const fillFor = (id: string) => sliceFill(color.get(id) ?? BLUE, selected, id)
  const shape = stackTop(slices.map((slice) => slice.key))
  return (
    <Card padding="md" className="mt-4">
      <p className={chartTitle}>{label}</p>
      <p className={`mt-4 ${sectionLabel}`}>Total</p>
      <ShareBar
        slices={slices.map((slice) => ({ id: slice.key, label: slice.label, amount: slice.amount, color: color.get(slice.key) ?? BLUE }))}
        selected={selected}
        onToggle={onToggle}
        inset={PLOT_INSET}
      />
      <div className="border-t border-border pt-6">
        <p className={sectionLabel}>By month</p>
        <div className="mt-4 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 224 }}>
            <BarChart data={points} margin={CHART_MARGIN}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="month" tick={TICK} tickFormatter={(value) => formatMonth(String(value))} interval={0} axisLine={false} tickLine={false} />
              <YAxis tick={TICK} tickFormatter={(value) => formatAxisAmount(Number(value))} width={AXIS_WIDTH} axisLine={false} tickLine={false} />
              <Tooltip
                formatter={(value, name) => [formatValue(asNumber(value)), String(name)]}
                labelFormatter={(value) => formatMonth(String(value))}
                contentStyle={tooltipStyle}
              />
              {slices.map((slice) => (
                <Bar
                  key={slice.key}
                  dataKey={slice.key}
                  name={slice.label}
                  stackId="issued"
                  fill={fillFor(slice.key)}
                  shape={shape}
                  onClick={() => onToggle?.(slice.key)}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legend
          selected={selected}
          onToggle={onToggle}
          items={slices.map((slice) => ({
            id: slice.key,
            label: slice.label,
            color: color.get(slice.key) ?? BLUE,
            swatch: "bar",
          }))}
        />
      </div>
    </Card>
  )
}

function ShareBar({
  slices,
  selected = [],
  onToggle,
  inset,
}: {
  slices: { id: string; label: string; amount: number; color: string }[]
  selected?: string[]
  onToggle?: (id: string) => void
  inset?: { left: number; right: number }
}) {
  const total = slices.reduce((sum, slice) => sum + slice.amount, 0)
  if (total <= 0) return null
  const percents = sharePercents(slices.map((slice) => slice.amount))
  return (
    <div className="mt-4 mb-8" style={inset ? { paddingLeft: inset.left, paddingRight: inset.right } : undefined}>
      <div className="flex gap-1">
        {slices.map((slice, index) => {
          const percent = percents[index] ?? 0
          return (
            <div key={slice.id} style={{ flex: `${slice.amount} 1 0` }} className="min-w-0">
              {percent >= 12 ? (
                <>
                  <p className="text-2xl font-semibold tracking-tight text-neutral-900">{percent}%</p>
                  <p className="truncate text-xs text-neutral-500">{slice.label}</p>
                </>
              ) : (
                <span className="sr-only">
                  {slice.label} {percent}%
                </span>
              )}
            </div>
          )
        })}
      </div>
      <div className="mt-3 flex h-8 gap-1">
        {slices.map((slice, index) => {
          const percent = percents[index] ?? 0
          const faded = selected.length > 0 && !selected.includes(slice.id)
          const style = { flex: `${slice.amount} 1 0`, backgroundColor: faded ? `${slice.color}55` : slice.color }
          const title = `${slice.label} ${percent}%`
          if (!onToggle) return <div key={slice.id} style={style} className="h-8 min-w-0 rounded" title={title} />
          return (
            <button
              key={slice.id}
              type="button"
              title={title}
              aria-pressed={selected.includes(slice.id)}
              onClick={() => onToggle(slice.id)}
              style={style}
              className="h-8 min-w-0 rounded"
            />
          )
        })}
      </div>
    </div>
  )
}

function sharePercents(amounts: number[]) {
  const total = amounts.reduce((sum, amount) => sum + amount, 0)
  if (total <= 0) return amounts.map(() => 0)
  const raw = amounts.map((amount) => (amount / total) * 100)
  const percents = raw.map((value) => Math.floor(value))
  let left = 100 - percents.reduce((sum, value) => sum + value, 0)
  const order = raw
    .map((value, index) => ({ index, fraction: value - (percents[index] ?? 0) }))
    .sort((leftItem, rightItem) => rightItem.fraction - leftItem.fraction || leftItem.index - rightItem.index)
  for (const item of order) {
    if (left <= 0) break
    percents[item.index] = (percents[item.index] ?? 0) + 1
    left -= 1
  }
  return percents
}

function stackTop(keys: string[]) {
  return (props: { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: Record<string, unknown>; dataKey?: unknown }) => {
    const x = Number(props.x ?? 0)
    const y = Number(props.y ?? 0)
    const width = Number(props.width ?? 0)
    const height = Number(props.height ?? 0)
    if (!(width > 0) || !(height > 0)) return <g />
    const index = keys.indexOf(String(props.dataKey ?? ""))
    const covered = keys.slice(index + 1).some((key) => Number(props.payload?.[key] ?? 0) > 0)
    if (covered) return <rect x={x} y={y} width={width} height={height} fill={props.fill} />
    return <path d={roundedTopPath(x, y, width, height, BAR_RADIUS)} fill={props.fill} />
  }
}

function roundedTopPath(x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height)
  return `M ${x},${y + height} L ${x},${y + r} Q ${x},${y} ${x + r},${y} L ${x + width - r},${y} Q ${x + width},${y} ${x + width},${y + r} L ${x + width},${y + height} Z`
}

function sliceFill(color: string, selected: string[], id: string) {
  if (selected.length === 0 || selected.includes(id)) return color
  return `${color}55`
}

type LegendItem = { id?: string; label: string; color: string; swatch: "line" | "bar" }

// Items are expected in order of importance; the rest go behind the "more" menu.
const LEGEND_LIMIT = 10

function Legend({
  items,
  note,
  selected = [],
  onToggle,
}: {
  items: LegendItem[]
  note?: string
  selected?: string[]
  onToggle?: (id: string) => void
}) {
  const filtering = selected.length > 0
  const isSelected = (item: LegendItem) => item.id !== undefined && selected.includes(item.id)
  const overflow = items.slice(LEGEND_LIMIT)
  // A selected item stays visible even when it ranks below the limit.
  const shown = items.filter((item, index) => index < LEGEND_LIMIT || isSelected(item))
  return (
    <div className={`mt-3 flex flex-wrap items-center text-xs text-neutral-600 ${filtering ? "gap-2" : "gap-4"}`}>
      {shown.map((item) => {
        const on = filtering && isSelected(item)
        const faded = filtering && !on
        return (
          <span
            key={item.id ?? item.label}
            className={`inline-flex items-center gap-2 ${filtering ? "rounded px-2 py-1" : ""} ${on ? "bg-neutral-900 font-medium text-white" : ""} ${faded ? "opacity-40" : ""}`}
          >
            <LegendSwatch item={item} color={on ? "#ffffff" : item.color} />
            {item.label}
          </span>
        )
      })}
      {overflow.length > 0 ? <LegendMore items={overflow} selected={selected} onToggle={onToggle} /> : null}
      {note ? <span>{note}</span> : null}
    </div>
  )
}

function LegendSwatch({ item, color }: { item: LegendItem; color: string }) {
  return (
    <span
      className={item.swatch === "line" ? "inline-block h-0.5 w-4 rounded-full" : "inline-block size-2.5 shrink-0 rounded-sm"}
      style={{ backgroundColor: color }}
    />
  )
}

function LegendMore({ items, selected, onToggle }: { items: LegendItem[]; selected: string[]; onToggle?: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className="rounded border border-border px-2 py-1 font-medium text-neutral-700 hover:bg-neutral-50"
      >
        +{items.length} more
      </button>
      {open ? (
        <ul id={listId} className="absolute top-full left-0 z-20 mt-1 max-h-64 w-72 overflow-y-auto rounded-md border border-border bg-white p-1 shadow-lg">
          {items.map((item) => {
            const on = item.id !== undefined && selected.includes(item.id)
            const content = (
              <>
                <LegendSwatch item={item} color={item.color} />
                <span className="min-w-0 truncate">{item.label}</span>
              </>
            )
            const row = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left"
            return (
              <li key={item.id ?? item.label}>
                {onToggle && item.id !== undefined ? (
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => onToggle(item.id as string)}
                    className={`${row} ${on ? "bg-neutral-900 font-medium text-white" : "hover:bg-neutral-50"}`}
                  >
                    {content}
                  </button>
                ) : (
                  <span className={row}>{content}</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

const tooltipStyle = { fontSize: 12, borderColor: "#e7e5e4" }

export function ChartTypes() {
  const stack: MonthStack = {
    series: [
      { key: "northwind", label: "Northwind" },
      { key: "contoso", label: "Contoso" },
    ],
    months: [
      { month: "2026-01", values: { northwind: 42000, contoso: 18000 } },
      { month: "2026-02", values: { northwind: 36000, contoso: 24000 } },
      { month: "2026-03", values: { northwind: 51000, contoso: 15000 } },
    ],
  }
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <FacePie
          label="Issued face value"
          empty="No convertible face value."
          slices={[
            { id: "sold", label: "Sold", amount: 86000, color: GREEN },
            { id: "unsold", label: "Not sold", amount: 24000, color: STONE },
          ]}
        />
        <FaceHistogram
          label="Cleared APR"
          samples={[
            { rate: 0.08, face: 12000 },
            { rate: 0.1, face: 28000 },
            { rate: 0.12, face: 34000 },
            { rate: 0.15, face: 16000 },
          ]}
          formatTick={(value) => formatApr(value)}
          formatRange={(start, end) => (start === end ? formatApr(start) : `${formatApr(start)}–${formatApr(end)}`)}
        />
      </div>
      <DailyLines
        label="Issued, sold, and proceeds"
        initialCumulative={false}
        rows={[
          { date: "2026-01-06", issued: 20000, sold: 12000, proceeds: 11000 },
          { date: "2026-01-20", issued: 18000, sold: 15000, proceeds: 13800 },
          { date: "2026-02-03", issued: 26000, sold: 19000, proceeds: 17600 },
          { date: "2026-02-17", issued: 22000, sold: 21000, proceeds: 19400 },
        ]}
        series={[
          { key: "issued", label: "Issued", color: BLUE },
          { key: "sold", label: "Sold", color: GREEN },
          { key: "proceeds", label: "Proceeds", color: AMBER },
        ]}
      />
      <ShareMonth label="Sellers" stack={stack} formatValue={formatUsd} />
    </div>
  )
}

function asNumber(value: unknown) {
  return typeof value === "number" ? value : Number(value)
}

function formatMonth(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) return month
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  return new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(date)
}
