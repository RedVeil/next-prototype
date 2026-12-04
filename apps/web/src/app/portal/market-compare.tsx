"use client"

import { useEffect, useState } from "react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card } from "@/app/ui/card"
import { formatApr, formatAxisAmount } from "./format"
import { CompanyStatsLink } from "./company-stats-modal"
import { formatDays, formatScore, formatUsd } from "./market-present"
import { DailyLines } from "./seller-charts"
import { sharedBins, type CompanyRank, type CompanyRole, type RoleMonth, type RoleSeries, type SharedBin } from "./market-stats"

const COLORS = ["#171717", "#0f766e", "#57534e", "#115e59"]
const LIMIT = 4
const checkHead = "w-[1%] whitespace-nowrap px-4 py-3 text-left font-medium"
const checkCell = "w-[1%] whitespace-nowrap px-4 py-3"
const nameHead = "px-4 py-3 text-left font-medium"
const nameCell = "px-4 py-3 whitespace-nowrap"
const nameWrap = "flex max-w-72 items-center gap-2"
const textHead = "w-[1%] whitespace-nowrap px-4 py-3 text-left font-medium"
const textCell = "w-[1%] whitespace-nowrap px-4 py-3"
const numHead = "w-[1%] whitespace-nowrap px-4 py-3 text-right font-medium"
const numCell = "w-[1%] whitespace-nowrap px-4 py-3 text-right tabular-nums"

const roleLabel: Record<CompanyRole, string> = {
  seller: "Seller",
  obligor: "Obligor",
  both: "Seller and obligor",
}

export function MarketCompanies({
  companies,
  sellerSeries,
  obligorSeries,
}: {
  companies: CompanyRank[]
  sellerSeries: RoleSeries[]
  obligorSeries: RoleSeries[]
}) {
  const [selected, setSelected] = useState<string[]>([])
  const [role, setRole] = useState<"seller" | "obligor">("seller")
  useEffect(() => {
    const ids = new Set(companies.map((company) => company.id))
    setSelected((current) => current.filter((id) => ids.has(id)))
  }, [companies])
  const chosen = selected.flatMap((id, index) => {
    const company = companies.find((item) => item.id === id)
    if (!company) return []
    return [{ company, color: COLORS[index % COLORS.length] }]
  })

  function toggle(id: string) {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id)
      if (current.length >= LIMIT) return current
      return [...current, id]
    })
  }

  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold tracking-tight text-neutral-900">Companies</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Sellers and obligors on invoices in this slice, largest share first. Compare up to four. The company page opened from here uses the same invoices.
      </p>
      {companies.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-600">No companies match these filters.</p>
      ) : (
        <Card padding="none" className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-xs tracking-wide text-neutral-500 uppercase">
              <tr>
                <th className={checkHead}>Compare</th>
                <th className={nameHead}>Company</th>
                <th className={textHead}>Role</th>
                <th className={numHead}>Face value</th>
                <th className={numHead}>Share</th>
                <th className={numHead}>Sold face<br />value</th>
                <th className={numHead}>Matured face<br />value repaid</th>
                <th className={numHead}>Overdue</th>
                <th className={numHead}>Median APR</th>
                <th className={numHead}>Tenor<br />at sale</th>
                <th className={numHead}>Risk</th>
              </tr>
            </thead>
            <tbody>
              {companies.map((company) => {
                const index = selected.indexOf(company.id)
                const checked = index >= 0
                return (
                  <tr key={company.id} className="border-b border-border last:border-0">
                    <td className={checkCell}>
                      <input
                        type="checkbox"
                        aria-label={`Compare ${company.legalName}`}
                        checked={checked}
                        disabled={!checked && selected.length >= LIMIT}
                        onChange={() => toggle(company.id)}
                      />
                    </td>
                    <td className={nameCell}>
                      <span className={nameWrap} title={company.legalName}>
                        <span
                          className="inline-block size-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: checked ? COLORS[index % COLORS.length] : "transparent" }}
                        />
                        <CompanyStatsLink id={company.id} invoiceIds={company.invoiceIds} className="min-w-0 truncate text-left">
                          {company.legalName}
                        </CompanyStatsLink>
                      </span>
                    </td>
                    <td className={textCell}>{roleLabel[company.role]}</td>
                    <td className={numCell}>{formatUsd(company.face)}</td>
                    <td className={numCell}>{formatAprOrDash(company.share)}</td>
                    <td className={numCell}>{formatUsd(company.soldFace)}</td>
                    <td className={numCell}>{formatAprOrDash(company.repaidShare)}</td>
                    <td className={numCell}>{formatUsd(company.overdueFace)}</td>
                    <td className={numCell}>{formatAprOrDash(company.medianApr)}</td>
                    <td className={numCell}>{formatDays(company.medianTenor)}</td>
                    <td className={numCell}>{formatScore(company.riskScore)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
      {chosen.length > 0 ? (
        <Comparison chosen={chosen} role={role} onRole={setRole} sellerSeries={sellerSeries} obligorSeries={obligorSeries} />
      ) : null}
    </section>
  )
}

function Comparison({
  chosen,
  role,
  onRole,
  sellerSeries,
  obligorSeries,
}: {
  chosen: { company: CompanyRank; color: string }[]
  role: "seller" | "obligor"
  onRole: (role: "seller" | "obligor") => void
  sellerSeries: RoleSeries[]
  obligorSeries: RoleSeries[]
}) {
  const series = new Map((role === "seller" ? sellerSeries : obligorSeries).map((item) => [item.id, item]))
  const plotted = chosen.filter((item) => (series.get(item.company.id)?.invoices ?? 0) > 0)
  const missing = chosen.filter((item) => (series.get(item.company.id)?.invoices ?? 0) === 0)
  const lines = plotted.map((item) => ({ key: item.company.id, label: item.company.legalName, color: item.color }))
  const soldRows = alignMonths(plotted, series, (month) => month.soldFace)
  const rateRows = alignMonths(plotted, series, (month) => (month.maturedFace > 0 ? month.repaidFace / month.maturedFace : null))
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-base font-semibold tracking-tight text-neutral-900">Comparison</h3>
        <div className="flex rounded-md border border-border p-0.5">
          <RoleButton label="As seller" pressed={role === "seller"} onClick={() => onRole("seller")} />
          <RoleButton label="As obligor" pressed={role === "obligor"} onClick={() => onRole("obligor")} />
        </div>
      </div>
      {missing.length > 0 ? (
        <p className="mt-3 text-sm text-neutral-600">
          No invoices as {role === "seller" ? "seller" : "obligor"}: {missing.map((item) => item.company.legalName).join(", ")}.
        </p>
      ) : null}
      <Card padding="none" className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-xs tracking-wide text-neutral-500 uppercase">
            <tr>
              <th className={nameHead}>Company</th>
              <th className={numHead}>Face value</th>
              <th className={numHead}>Share</th>
              <th className={numHead}>Sold face<br />value</th>
              <th className={numHead}>Matured face<br />value repaid</th>
              <th className={numHead}>Overdue</th>
              <th className={numHead}>Median APR</th>
              <th className={numHead}>Tenor<br />at sale</th>
            </tr>
          </thead>
          <tbody>
            {chosen.map((item) => (
              <tr key={item.company.id} className="border-b border-border last:border-0">
                <td className={nameCell}>
                  <span className={nameWrap} title={item.company.legalName}>
                    <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: item.color }} />
                    <span className="min-w-0 truncate">{item.company.legalName}</span>
                  </span>
                </td>
                <td className={numCell}>{formatUsd(item.company.face)}</td>
                <td className={numCell}>{formatAprOrDash(item.company.share)}</td>
                <td className={numCell}>{formatUsd(item.company.soldFace)}</td>
                <td className={numCell}>{formatAprOrDash(item.company.repaidShare)}</td>
                <td className={numCell}>{formatUsd(item.company.overdueFace)}</td>
                <td className={numCell}>{formatAprOrDash(item.company.medianApr)}</td>
                <td className={numCell}>{formatDays(item.company.medianTenor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {plotted.length === 0 ? null : (
        <div className="mt-4 grid gap-4">
          {soldRows.length === 0 ? (
            <p className="text-sm text-neutral-600">No sold invoices in this window.</p>
          ) : (
            <DailyLines
              label="Sold face value"
              rows={soldRows}
              series={lines}
              allowOwnScale
              initialResolution="month"
              initialCumulative
            />
          )}
          {rateRows.every((row) => lines.every((line) => row[line.key] === null || row[line.key] === undefined)) ? (
            <p className="text-sm text-neutral-600">No matured sales in this window.</p>
          ) : (
            <DailyLines
              label="Matured face value repaid"
              rows={rateRows}
              series={lines}
              allowCumulative={false}
              initialCumulative={false}
              initialResolution="month"
              formatValue={formatApr}
            />
          )}
          <GroupedBins label="Cleared APR" companies={plotted} samples={samplesFor(plotted, series, "apr")} tick={formatApr} />
          <GroupedBins label="Discount" companies={plotted} samples={samplesFor(plotted, series, "discount")} tick={formatApr} />
          <GroupedBins label="Tenor at sale" companies={plotted} samples={samplesFor(plotted, series, "tenor")} tick={(value) => formatDays(value)} />
        </div>
      )}
    </div>
  )
}

function alignMonths(
  plotted: { company: CompanyRank }[],
  series: Map<string, RoleSeries>,
  pick: (month: RoleMonth) => number | null,
) {
  const months = [...new Set(plotted.flatMap((item) => series.get(item.company.id)?.months.map((month) => month.month) ?? []))].sort()
  return months.map((month) => {
    const row: Record<string, string | number | null> = { date: month }
    for (const item of plotted) {
      const point = series.get(item.company.id)?.months.find((entry) => entry.month === month)
      row[item.company.id] = point ? pick(point) : null
    }
    return row
  })
}

function samplesFor(
  plotted: { company: CompanyRank }[],
  series: Map<string, RoleSeries>,
  key: "apr" | "discount" | "tenor",
) {
  return plotted.flatMap((item) => (series.get(item.company.id)?.[key] ?? []).map((sample) => ({ id: item.company.id, value: sample.value, face: sample.face })))
}

function GroupedBins({
  label,
  companies,
  samples,
  tick,
}: {
  label: string
  companies: { company: CompanyRank; color: string }[]
  samples: { id: string; value: number; face: number }[]
  tick: (value: number) => string
}) {
  const bins = sharedBins(samples)
  if (bins.length === 0) return null
  const rows = bins.map((bin) => binRow(bin, companies, tick))
  return (
    <Card padding="md">
      <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
      <div className="mt-3 h-52 w-full">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 208 }}>
          <BarChart data={rows} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
            <CartesianGrid stroke="#e7e5e4" vertical={false} />
            <XAxis dataKey="label" tick={{ fill: "#737373", fontSize: 11 }} interval={0} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: "#737373", fontSize: 11 }} tickFormatter={(value) => formatAxisAmount(Number(value))} width={72} axisLine={false} tickLine={false} />
            <Tooltip formatter={(value, name) => [formatUsd(typeof value === "number" ? value : Number(value)), String(name)]} contentStyle={{ fontSize: 12, borderColor: "#e7e5e4" }} />
            {companies.map((item) => (
              <Bar key={item.company.id} dataKey={item.company.id} name={item.company.legalName} fill={item.color} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

function binRow(bin: SharedBin, companies: { company: CompanyRank }[], tick: (value: number) => string) {
  const row: Record<string, string | number> = { label: tick(bin.start) }
  for (const item of companies) row[item.company.id] = bin.amount[item.company.id] ?? 0
  return row
}

function RoleButton({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={`rounded px-2 py-1 text-xs ${pressed ? "bg-neutral-100 font-medium text-neutral-900" : "text-neutral-400"}`}>
      {label}
    </button>
  )
}

function formatAprOrDash(value: number | null) {
  if (value === null) return "—"
  return formatApr(value)
}
