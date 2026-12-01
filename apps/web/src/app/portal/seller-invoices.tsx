"use client"

import { useState, type FormEvent, type ReactNode } from "react"
import { daysUntilDue } from "@/app/match/match"
import { formatDateOnly, formatInvoiceDuration } from "./format"
import { useLocalDate } from "./local-date"
import { MoneyGroup } from "./money-value"
import { RequestQuotes } from "./request-quotes"
import { auctionPastDeadline } from "./seller-query"
import {
  SELLER_PAGE_SIZE,
  blankSellerQuery,
  parseSellerQuery,
  selectSellerInvoices,
  sellerFiltersActive,
  type SellerOffer,
  type SellerQuery,
  type SellerSale,
} from "./seller-query"

export type SellerInvoiceRow = {
  id: string
  documentId: string
  obligor: string
  goods: string
  faceValue: number
  currency: string
  riskScore: number
  issued: string
  dueDate: string
  soldPrice: number | null
  repaid: boolean
  repaidOn: string | null
  unsold: boolean
  offer: number | null
  auctionStatus: string | null
  auctionDeadline: string | null
}

const COLUMNS: { key: string; label: string; sort?: SellerQuery["sort"] }[] = [
  { key: "number", label: "Invoice", sort: "number" },
  { key: "customer", label: "Customer", sort: "customer" },
  { key: "goods", label: "Goods" },
  { key: "due", label: "Issued / Due", sort: "issued" },
  { key: "duration", label: "Duration", sort: "duration" },
  { key: "amount", label: "Value", sort: "amount" },
  { key: "sell", label: "Sell price" },
]

function isOverdue(today: string, dueDate: string) {
  const days = daysUntilDue(today, dueDate)
  return days !== null && days < 0
}

function quoteLabel(invoice: SellerInvoiceRow) {
  if (auctionPastDeadline(invoice.auctionStatus, invoice.auctionDeadline)) return "Auction expired"
  if (invoice.auctionStatus === "open" || invoice.auctionStatus === "accepting" || invoice.auctionStatus === "submitted") {
    return "Auction"
  }
  if (invoice.auctionStatus === "setup_pending") return "Sign setup"
  return "Request quotes"
}

export function SellerInvoices({
  invoices,
  rate,
  auctionHours,
  actions,
  intro = true,
  onChanged,
}: {
  invoices: SellerInvoiceRow[]
  rate: number | null
  auctionHours: number
  actions?: ReactNode
  intro?: boolean
  onChanged?: () => void
}) {
  const [query, setQuery] = useState<SellerQuery>(blankSellerQuery)
  const [overduePage, setOverduePage] = useState(1)
  const [draft, setDraft] = useState({ q: "", sale: "all" as SellerSale, offer: "any" as SellerOffer })
  const today = useLocalDate()
  const filtersActive = sellerFiltersActive(query)

  if (invoices.length === 0) return <EmptyInvoices actions={actions} />

  const currentInvoices = invoices.filter((invoice) => !isOverdue(today, invoice.dueDate))
  const overdueInvoices = invoices.filter((invoice) => isOverdue(today, invoice.dueDate))
  const current = selectSellerInvoices(currentInvoices, query)
  const overdue = selectSellerInvoices(overdueInvoices, { ...query, page: overduePage })

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = parseSellerQuery({ q: draft.q, sale: draft.sale, offer: draft.offer })
    setOverduePage(1)
    setQuery((currentQuery) => ({ ...currentQuery, q: parsed.q, sale: parsed.sale, offer: parsed.offer, page: 1 }))
  }

  function clear() {
    setDraft({ q: "", sale: "all", offer: "any" })
    setOverduePage(1)
    setQuery(blankSellerQuery)
  }

  function sortBy(key: SellerQuery["sort"]) {
    setOverduePage(1)
    setQuery((currentQuery) => {
      const dir = currentQuery.sort === key && currentQuery.dir === "asc" ? "desc" : "asc"
      return { ...currentQuery, sort: key, dir, page: 1 }
    })
  }

  return (
    <div className={intro ? "mt-8" : ""}>
      {intro ? (
        <>
          <h2 className="text-lg font-semibold tracking-tight text-neutral-900">Invoices</h2>
          <p className="mt-2 text-sm text-neutral-500">Invoices that are not overdue, then invoices that are overdue.</p>
        </>
      ) : null}
      <div className={`${intro ? "mt-4" : ""} flex flex-wrap items-center gap-3`}>
        <form onSubmit={onSearch} className="flex flex-wrap items-center gap-3">
          <input
            name="q"
            value={draft.q}
            onChange={(event) => setDraft((current) => ({ ...current, q: event.target.value }))}
            placeholder="Invoice or customer"
            aria-label="Search invoices"
            className="h-10 w-64 max-w-full rounded-md border border-border bg-white px-3 text-sm"
          />
          <select
            name="sale"
            value={draft.sale}
            onChange={(event) => setDraft((current) => ({ ...current, sale: event.target.value as SellerSale }))}
            aria-label="Sale status"
            className="h-10 rounded-md border border-border bg-white px-3 text-sm"
          >
            <option value="all">All sales</option>
            <option value="unsold">Unsold</option>
            <option value="sold">Sold</option>
          </select>
          <select
            name="offer"
            value={draft.offer}
            onChange={(event) => setDraft((current) => ({ ...current, offer: event.target.value as SellerOffer }))}
            aria-label="Offer status"
            className="h-10 rounded-md border border-border bg-white px-3 text-sm"
          >
            <option value="any">Any offer</option>
            <option value="open">Open offer</option>
            <option value="accepted">Accepted</option>
            <option value="none">No offer</option>
          </select>
          <button type="submit" className="h-10 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white">
            Search
          </button>
          {filtersActive ? (
            <button type="button" onClick={clear} className="text-sm font-medium text-neutral-900 underline">
              Clear
            </button>
          ) : null}
        </form>
        {actions ? <div className="ml-auto shrink-0">{actions}</div> : null}
      </div>
      <InvoiceTable
        title="Not overdue"
        empty={currentInvoices.length === 0 ? "No invoices are still due." : "No invoices match these filters."}
        selected={current}
        today={today}
        rate={rate}
        auctionHours={auctionHours}
        query={query}
        onChanged={onChanged}
        onSort={sortBy}
        onPage={(page) => setQuery((currentQuery) => ({ ...currentQuery, page }))}
      />
      <InvoiceTable
        title="Overdue"
        empty={overdueInvoices.length === 0 ? "No invoices are overdue." : "No invoices match these filters."}
        selected={overdue}
        today={today}
        rate={rate}
        auctionHours={auctionHours}
        query={query}
        onChanged={onChanged}
        onSort={sortBy}
        onPage={setOverduePage}
      />
    </div>
  )
}

function InvoiceTable({
  title,
  empty,
  selected,
  today,
  rate,
  auctionHours,
  query,
  onChanged,
  onSort,
  onPage,
}: {
  title: string
  empty: string
  selected: ReturnType<typeof selectSellerInvoices<SellerInvoiceRow>>
  today: string
  rate: number | null
  auctionHours: number
  query: SellerQuery
  onChanged?: () => void
  onSort: (key: SellerQuery["sort"]) => void
  onPage: (page: number) => void
}) {
  const pageStart = selected.total === 0 ? 0 : (selected.page - 1) * SELLER_PAGE_SIZE + 1
  const pageEnd = (selected.page - 1) * SELLER_PAGE_SIZE + selected.rows.length
  return (
    <section className="mt-8">
      <h3 className="text-sm font-semibold tracking-tight text-neutral-900">{title}</h3>
      <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-white">
        <table className="w-max min-w-full text-left text-sm">
          <thead className="border-b border-border text-xs tracking-wide text-neutral-500 uppercase">
            <tr>
              {COLUMNS.map((column) => {
                const sort = column.sort
                const active = sort !== undefined && query.sort === sort
                return (
                  <th
                    key={column.key}
                    className="px-3 py-3 font-medium whitespace-nowrap"
                    aria-sort={sort ? (active ? (query.dir === "asc" ? "ascending" : "descending") : "none") : undefined}
                  >
                    {sort ? (
                      <button
                        type="button"
                        onClick={() => onSort(sort)}
                        className={active ? "text-neutral-900" : "hover:text-neutral-800"}
                      >
                        {column.label}
                        {active ? (query.dir === "asc" ? " ↑" : " ↓") : ""}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                )
              })}
              <th className="px-3 py-3 font-medium whitespace-nowrap"></th>
            </tr>
          </thead>
          <tbody>
            {selected.rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-neutral-500">
                  {empty}
                </td>
              </tr>
            ) : (
              selected.rows.map((invoice) => {
                const offered = invoice.unsold ? invoice.offer : invoice.soldPrice
                const label = quoteLabel(invoice)
                const canRequest =
                  invoice.unsold && !invoice.repaid && !(isOverdue(today, invoice.dueDate) && label === "Request quotes")
                return (
                  <tr key={invoice.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-3 font-medium whitespace-nowrap text-neutral-900">{invoice.documentId}</td>
                    <td className="max-w-40 truncate px-3 py-3" title={invoice.obligor}>
                      {invoice.obligor}
                    </td>
                    <td className="max-w-36 truncate px-3 py-3" title={invoice.goods || undefined}>
                      {invoice.goods || "—"}
                    </td>
                    <td className="px-3 py-3 align-top whitespace-nowrap">
                      <div>Issued {formatDateOnly(invoice.issued)}</div>
                      <div className="text-neutral-500">Due {formatDateOnly(invoice.dueDate)}</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {formatInvoiceDuration({
                        today,
                        issued: invoice.issued,
                        due: invoice.dueDate,
                        repaid: invoice.repaid,
                        repaidOn: invoice.repaidOn,
                      })}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      <MoneyGroup rows={[{ amount: invoice.faceValue, currency: invoice.currency }]} rate={rate} compact />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {offered === null ? (
                        "—"
                      ) : (
                        <MoneyGroup rows={[{ amount: offered, currency: invoice.currency }]} rate={rate} compact />
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {!invoice.unsold ? (
                        <span className="text-xs font-medium text-emerald-800">Sold</span>
                      ) : canRequest ? (
                        <RequestQuotes
                          invoice={{
                            id: invoice.id,
                            documentId: invoice.documentId,
                            customer: invoice.obligor,
                            face: invoice.faceValue,
                            currency: invoice.currency,
                            risk: invoice.riskScore,
                            issued: invoice.issued,
                            due: invoice.dueDate,
                          }}
                          hours={auctionHours}
                          onChanged={onChanged}
                          label={label}
                        />
                      ) : null}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex items-center justify-between text-sm text-neutral-600">
        <p>
          {pageStart}–{pageEnd} of {new Intl.NumberFormat("en-US").format(selected.total)}
        </p>
        <div className="flex gap-3">
          {selected.page > 1 ? (
            <button type="button" onClick={() => onPage(selected.page - 1)} className="font-medium text-neutral-900 underline">
              Previous
            </button>
          ) : (
            <span className="text-neutral-400">Previous</span>
          )}
          {selected.page < selected.pageCount ? (
            <button type="button" onClick={() => onPage(selected.page + 1)} className="font-medium text-neutral-900 underline">
              Next
            </button>
          ) : (
            <span className="text-neutral-400">Next</span>
          )}
        </div>
      </div>
    </section>
  )
}

function EmptyInvoices({ actions }: { actions?: ReactNode }) {
  return (
    <>
      {actions ? <div className="flex justify-end">{actions}</div> : null}
      <p className={`${actions ? "mt-4" : "mt-6"} text-sm leading-relaxed text-neutral-600`}>
        Invoices appear here after one is added for this organisation.
      </p>
    </>
  )
}
