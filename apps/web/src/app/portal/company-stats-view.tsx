"use client"

import { useMemo, useState } from "react"
import dynamic from "next/dynamic"
import { Card } from "@/app/ui/card"
import { Chevron } from "@/app/ui/icons"
import { Fact } from "@/app/ui/fact"
import { MultiSelect } from "@/app/ui/multi-select"
import { formatApr } from "./format"
import { formatUsd, formatScore, joinList } from "./market-present"
import type { CompanyBooksData, LensOption, RoleKind, RoleLens, RoleLensGroup } from "./company-stats"
import { applyRoleLens, companyBookStats, roleLensCatalog, roleLensIds } from "./company-stats"

const SellerCharts = dynamic(() => import("./seller-charts").then((module) => module.SellerCharts), {
  ssr: false,
  loading: () => <p className="mt-8 text-sm text-neutral-600">Loading charts.</p>,
})

const emptyLens: RoleLens = { sellerIds: [], obligorIds: [], currencies: [], products: [] }

export function CompanyBooksView({ books, inset = true }: { books: CompanyBooksData; inset?: boolean }) {
  const cards = [books.seller.empty, books.buyer.empty, books.obligor.empty].filter((empty) => !empty).length
  const alone = cards === 1
  return (
    <div className={inset ? "mt-10" : undefined}>
      <h2 className="text-3xl font-semibold tracking-tight text-neutral-900">{books.legalName || "Company"}</h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-neutral-600">
        {books.description.trim() || "No description."}
      </p>
      <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact size="sm" numeric label="Company id" value={books.companyId || "—"} />
        <Fact size="sm" numeric label="Region" value={books.country || "—"} />
        <Fact size="sm" numeric label="Industries" value={joinList(books.industries)} />
        <Fact size="sm" numeric label="Invoice currencies" value={joinList(books.invoiceCurrencies)} />
        <Fact size="sm" numeric label="Risk score" value={formatScore(books.riskScore)} />
      </dl>
      {books.seller.empty ? null : (
        <RoleCard key={`${books.source.organisationId}:seller`} title="As seller" role="seller" source={books.source} defaultOpen={alone} />
      )}
      {books.buyer.empty ? null : (
        <RoleCard key={`${books.source.organisationId}:buyer`} title="As buyer" role="buyer" source={books.source} defaultOpen={alone} />
      )}
      {books.obligor.empty ? null : (
        <RoleCard key={`${books.source.organisationId}:obligor`} title="As obligor" role="obligor" source={books.source} defaultOpen={alone} />
      )}
    </div>
  )
}

function RoleCard({
  title,
  role,
  source,
  defaultOpen,
}: {
  title: string
  role: RoleKind
  source: CompanyBooksData["source"]
  defaultOpen: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Card as="section" padding="none" className="mt-10">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between px-5 py-4 text-left"
      >
        <h2 className="text-xl font-semibold tracking-tight text-neutral-900">{title}</h2>
        <Chevron open={open} className="text-neutral-500 transition-transform" />
      </button>
      {open ? (
        <div className="border-t border-border px-5 pb-5">
          <RoleStats role={role} source={source} />
        </div>
      ) : null}
    </Card>
  )
}

function RoleStats({ role, source }: { role: RoleKind; source: CompanyBooksData["source"] }) {
  const [lens, setLens] = useState<RoleLens>(emptyLens)
  const catalog = useMemo(() => roleLensCatalog(source, role), [source, role])
  const book = useMemo(() => companyBookStats(applyRoleLens(source, role, lens))[role], [source, role, lens])
  const sellerBook = useMemo(() => companyBookStats(applyRoleLens(source, role, { ...lens, sellerIds: [] }))[role], [source, role, lens])
  const obligorBook = useMemo(() => companyBookStats(applyRoleLens(source, role, { ...lens, obligorIds: [] }))[role], [source, role, lens])
  const currencyBook = useMemo(() => companyBookStats(applyRoleLens(source, role, { ...lens, currencies: [] }))[role], [source, role, lens])
  const productBook = useMemo(() => companyBookStats(applyRoleLens(source, role, { ...lens, products: [] }))[role], [source, role, lens])
  const available = {
    seller: roleLensIds(applyRoleLens(source, role, { ...lens, sellerIds: [] }), role, "seller"),
    obligor: roleLensIds(applyRoleLens(source, role, { ...lens, obligorIds: [] }), role, "obligor"),
    currency: roleLensIds(applyRoleLens(source, role, { ...lens, currencies: [] }), role, "currency"),
    product: roleLensIds(applyRoleLens(source, role, { ...lens, products: [] }), role, "product"),
  }
  const active = lens.sellerIds.length + lens.obligorIds.length + lens.currencies.length + lens.products.length > 0
  const parties = [
    ...(role === "seller" ? [] : [{ label: "Sellers", group: "seller" as const, book: sellerBook, selected: lens.sellerIds }]),
    ...(role === "obligor" ? [] : [{ label: "Obligors", group: "obligor" as const, book: obligorBook, selected: lens.obligorIds }]),
  ]

  function setGroup(group: RoleLensGroup, ids: string[]) {
    setLens((current) => ({
      sellerIds: group === "seller" ? ids : current.sellerIds,
      obligorIds: group === "obligor" ? ids : current.obligorIds,
      currencies: group === "currency" ? ids : current.currencies,
      products: group === "product" ? ids : current.products,
    }))
  }

  function toggle(group: RoleLensGroup, id: string) {
    setGroup(group, toggleId(idsFor(lens, group), id))
  }

  return (
    <div>
      <SellerLensBar role={role} catalog={catalog} lens={lens} available={available} onChange={setGroup} />
      {active ? (
        <p className="mt-3 text-sm text-neutral-600">
          {lensSummary(catalog, lens, book.originated.count)}{" "}
          <button type="button" className="font-medium text-neutral-900 underline" onClick={() => setLens(emptyLens)}>
            Clear
          </button>
        </p>
      ) : null}
      {book.skipped > 0 ? (
        <p className="mt-2 text-sm text-neutral-600">
          {book.skipped === 1 ? "1 invoice is" : `${book.skipped} invoices are`} left out of the USD totals because the
          currency could not be converted.
        </p>
      ) : null}
      <Card
        as="dl"
        padding="md"
        className={`mt-4 grid gap-4 sm:grid-cols-2 ${role === "buyer" ? "lg:grid-cols-4" : "lg:grid-cols-5"}`}
      >
        {role === "buyer" ? null : <Fact size="sm" numeric label="Originated face value" value={formatUsd(book.originated.face)} />}
        <Fact size="sm" numeric label={role === "buyer" ? "Bought face value" : "Sold face value"} value={formatUsd(book.sold.face)} />
        <Fact size="sm" numeric label={role === "buyer" ? "Price paid" : "Proceeds"} value={formatUsd(book.sold.proceeds)} />
        <Fact size="sm" numeric label="Repaid of those due" value={formatShare(book.repayment.repaidShare)} />
        <Fact size="sm" numeric label="Overdue face value" value={formatUsd(book.book.overdue.face)} />
      </Card>
      <SellerCharts
        book={book}
        parties={parties}
        currencies={currencyBook}
        products={productBook}
        selectedCurrencies={lens.currencies}
        selectedProducts={lens.products}
        onToggle={toggle}
      />
    </div>
  )
}

const groupLabels: Record<RoleLensGroup, string> = {
  seller: "Seller",
  obligor: "Obligor",
  currency: "Currency",
  product: "Product",
}

function groupsFor(role: RoleKind): RoleLensGroup[] {
  if (role === "seller") return ["obligor", "currency", "product"]
  if (role === "buyer") return ["seller", "obligor", "currency", "product"]
  return ["seller", "currency", "product"]
}

function SellerLensBar({
  role,
  catalog,
  lens,
  available,
  onChange,
}: {
  role: RoleKind
  catalog: ReturnType<typeof roleLensCatalog>
  lens: RoleLens
  available: Record<RoleLensGroup, Set<string>>
  onChange: (group: RoleLensGroup, ids: string[]) => void
}) {
  return (
    <div className="mt-4 flex flex-wrap items-start gap-3">
      {groupsFor(role).map((group) => (
        <MultiSelect
          key={group}
          label={groupLabels[group]}
          options={optionsFor(catalog, group).map((option) => ({
            value: option.id,
            label: option.label,
            disabled: !idsFor(lens, group).includes(option.id) && !available[group].has(option.id),
          }))}
          selected={idsFor(lens, group)}
          onChange={(ids) => onChange(group, ids)}
          emptyLabel="All"
          collapseAll={false}
          closeOnOnly
          hideWhenEmpty
          className="relative min-w-44"
        />
      ))}
    </div>
  )
}

function idsFor(lens: RoleLens, group: RoleLensGroup) {
  if (group === "seller") return lens.sellerIds
  if (group === "obligor") return lens.obligorIds
  if (group === "currency") return lens.currencies
  return lens.products
}

function optionsFor(catalog: ReturnType<typeof roleLensCatalog>, group: RoleLensGroup) {
  if (group === "seller") return catalog.sellers
  if (group === "obligor") return catalog.obligors
  if (group === "currency") return catalog.currencies
  return catalog.products
}

function lensSummary(catalog: ReturnType<typeof roleLensCatalog>, lens: RoleLens, count: number) {
  const parts: string[] = []
  const sellers = labelsFor(catalog.sellers, lens.sellerIds)
  const obligors = labelsFor(catalog.obligors, lens.obligorIds)
  const currencies = labelsFor(catalog.currencies, lens.currencies)
  const products = labelsFor(catalog.products, lens.products)
  if (sellers) parts.push(sellers)
  if (obligors) parts.push(obligors)
  if (currencies) parts.push(currencies)
  if (products) parts.push(`includes ${products}`)
  parts.push(count === 1 ? "1 invoice" : `${count} invoices`)
  return parts.join(" · ")
}

function labelsFor(options: LensOption[], selected: string[]) {
  return options
    .filter((option) => selected.includes(option.id))
    .map((option) => option.label)
    .join(" or ")
}

function toggleId(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

function formatShare(value: number | null) {
  return formatRate(value)
}

function formatRate(value: number | null) {
  if (value === null || !Number.isFinite(value)) return "—"
  return formatApr(value)
}
