"use client"

import type { FormEvent } from "react"
import dynamic from "next/dynamic"
import { Button } from "@/app/ui/button"
import { Card } from "@/app/ui/card"
import { Fact } from "@/app/ui/fact"
import { MultiSelect } from "@/app/ui/multi-select"
import { formatApr } from "./format"
import type { MarketData } from "./market-data"
import { MarketCompanies } from "./market-compare"
import { marketFiltersActive, parseMarketQuery, type MarketBook, type MarketQuery, type MarketWindow } from "./market-query"
import { formatUsd } from "./market-present"

const SellerCharts = dynamic(() => import("./seller-charts").then((module) => module.SellerCharts), {
  ssr: false,
  loading: () => <p className="mt-8 text-sm text-neutral-600">Loading charts.</p>,
})

const books: { id: MarketBook; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "history", label: "History" },
  { id: "all", label: "All" },
]

const windows: { id: MarketWindow; label: string }[] = [
  { id: "90", label: "90 days" },
  { id: "365", label: "1 year" },
  { id: "all", label: "All" },
]

function textOptions(values: string[]) {
  return values.map((value) => ({ value, label: value }))
}

function formRecord(form: FormData) {
  const grouped = new Map<string, string[]>()
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string") continue
    const current = grouped.get(key)
    if (current) current.push(value)
    else grouped.set(key, [value])
  }
  const record: Record<string, string | string[]> = {}
  for (const [key, values] of grouped) record[key] = values.length === 1 ? values[0] : values
  return record
}

export function MarketExplorer({
  query,
  data,
  pending = false,
  onApply,
}: {
  query: MarketQuery
  data: MarketData
  pending?: boolean
  onApply: (query: MarketQuery) => void
}) {
  const active = marketFiltersActive(query)

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onApply(parseMarketQuery(formRecord(new FormData(event.currentTarget))))
  }

  return (
    <div>
      <h2 className="text-lg font-semibold tracking-tight text-neutral-900">Market</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Region, currency, industry, company, and risk define the slice. A company or invoice must match every group.
      </p>
      {pending ? <p className="mt-3 text-sm text-neutral-600">Showing the previous slice.</p> : null}

      <Card key={JSON.stringify(query)} as="form" padding="md" className="mt-6" onSubmit={onSubmit}>
        <input type="hidden" name="applied" value="1" />
        <input type="hidden" name="book" value={query.book} />
        <input type="hidden" name="window" value={query.window} />
        <div className="flex flex-nowrap items-center gap-2">
          <MultiSelect name="region" label="Region" options={textOptions(data.regions)} selected={data.checkedRegions} />
          <MultiSelect name="currency" label="Currency" options={textOptions(data.currencies)} selected={data.checkedCurrencies} />
          <MultiSelect name="industry" label="Industry" options={textOptions(data.industries)} selected={data.checkedIndustries} />
          <MultiSelect
            key={data.checkedCompanies.join("\n")}
            name="company"
            label="Company"
            searchable
            scopeName="companyScope"
            options={data.companyOptions.map((company) => ({
              value: company.id,
              label: company.legalName,
              detail: company.companyId,
            }))}
            selected={data.checkedCompanies}
          />
          <RiskBound name="riskLow" label="Risk From" defaultValue={query.riskLow ?? 0} />
          <RiskBound name="riskHigh" label="Risk To" defaultValue={query.riskHigh ?? 10000} />
          <Button type="submit" size="narrow" className="shrink-0" disabled={pending}>
            {pending ? "Applying" : "Apply"}
          </Button>
          {active ? (
            <button type="button" onClick={() => onApply(parseMarketQuery({}))} className="shrink-0 text-sm font-medium text-neutral-900 underline">
              Clear
            </button>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <div className="flex rounded-md border border-border p-0.5">
            {books.map((item) => (
              <Toggle key={item.id} label={item.label} pressed={query.book === item.id} onClick={() => onApply({ ...query, book: item.id })} />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium tracking-wide text-neutral-500 uppercase">History window</span>
            <div className="flex rounded-md border border-border p-0.5">
              {windows.map((item) => (
                <Toggle key={item.id} label={item.label} pressed={query.window === item.id} onClick={() => onApply({ ...query, window: item.id })} />
              ))}
            </div>
          </div>
        </div>
        <p className="mt-2 text-sm text-neutral-500">The window covers history and comparison. All keeps every invoice in the other filters.</p>
      </Card>

      <MarketCharts data={data} />
      <MarketCompanies companies={data.companies} sellerSeries={data.sellerSeries} obligorSeries={data.obligorSeries} />
    </div>
  )
}

function RiskBound({ name, label, defaultValue }: { name: string; label: string; defaultValue: number }) {
  return (
    <label className="flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border bg-white px-2 text-sm">
      <span className="whitespace-nowrap text-neutral-500">{label}</span>
      <input
        name={name}
        type="number"
        min={0}
        max={10000}
        step={1}
        defaultValue={defaultValue}
        className="w-16 min-w-16 bg-transparent px-0 text-right tabular-nums outline-none"
      />
    </label>
  )
}

function MarketCharts({ data }: { data: MarketData }) {
  const book = data.charts
  return (
    <div className="mt-8">
      {book.skipped > 0 ? (
        <p className="mb-4 text-sm text-neutral-600">
          {book.skipped === 1 ? "1 invoice is" : `${book.skipped} invoices are`} left out of the USD totals because the currency could not be converted.
        </p>
      ) : null}
      <Card as="dl" padding="md" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Fact size="sm" numeric label="Originated face value" value={formatUsd(book.originated.face)} />
        <Fact size="sm" numeric label="Sold face value" value={formatUsd(book.sold.face)} />
        <Fact size="sm" numeric label="Proceeds" value={formatUsd(book.sold.proceeds)} />
        <Fact size="sm" numeric label="Repaid of those due" value={book.repayment.repaidShare === null ? "—" : formatApr(book.repayment.repaidShare)} />
        <Fact size="sm" numeric label="Overdue face value" value={formatUsd(book.book.overdue.face)} />
      </Card>
      <SellerCharts
        book={book}
        parties={[
          { label: "Sellers", group: "seller", book, selected: [] },
          { label: "Obligors", group: "obligor", book, selected: [] },
        ]}
        currencies={book}
        products={book}
        selectedCurrencies={[]}
        selectedProducts={[]}
        onToggle={() => {}}
      />
    </div>
  )
}

function Toggle({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={`rounded px-3 py-1.5 text-sm ${pressed ? "bg-neutral-100 font-medium text-neutral-900" : "text-neutral-400"}`}>
      {label}
    </button>
  )
}
