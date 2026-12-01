"use client"

import { useState, type FormEvent, type ReactNode } from "react"
import { formatDateOnly } from "./format"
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
  faceValue: number
  currency: string
  riskScore: number
  issued: string
  dueDate: string
  soldPrice: number | null
  repaid: boolean
  unsold: boolean
  offer: number | null
  auctionStatus: string | null
  auctionDeadline: string | null
}

const SORTABLE: { key: SellerQuery["sort"]; label: string }[] = [
  { key: "number", label: "Invoice" },
  { key: "customer", label: "Customer" },
  { key: "issued", label: "Issued" },
  { key: "due", label: "Due" },
  { key: "amount", label: "Amount" },
]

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
  const [draft, setDraft] = useState({ q: "", sale: "all" as SellerSale, offer: "any" as SellerOffer })
  const filtersActive = sellerFiltersActive(query)

  if (invoices.length === 0) return <EmptyInvoices actions={actions} />

  const selected = selectSellerInvoices(invoices, query)
  const pageStart = selected.total === 0 ? 0 : (selected.page - 1) * SELLER_PAGE_SIZE + 1
  const pageEnd = (selected.page - 1) * SELLER_PAGE_SIZE + selected.rows.length

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = parseSellerQuery({ q: draft.q, sale: draft.sale, offer: draft.offer })
    setQuery((current) => ({ ...current, q: parsed.q, sale: parsed.sale, offer: parsed.offer, page: 1 }))
  }

  function clear() {
    setDraft({ q: "", sale: "all", offer: "any" })
    setQuery(blankSellerQuery)
  }

  function sortBy(key: SellerQuery["sort"]) {
    setQuery((current) => {
      const dir = current.sort === key && current.dir === "asc" ? "desc" : "asc"
      return { ...current, sort: key, dir, page: 1 }
    })
  }

  return (
    <div className={intro ? "mt-8" : ""}>
      {intro ? (
        <>
          <h2 className="text-lg font-semibold tracking-tight text-neutral-900">Invoices</h2>
          <p className="mt-2 text-sm text-neutral-500">Invoices that are still due, plus any that are already sold.</p>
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
      <div className="mt-8 overflow-x-auto rounded-lg border border-border bg-white">
        <table className="w-full min-w-[880px] text-left text-sm">
          <thead className="border-b border-border text-xs tracking-wide text-neutral-500 uppercase">
            <tr>
              {SORTABLE.map((column) => {
                const active = query.sort === column.key
                return (
                  <th
                    key={column.key}
                    className="px-4 py-3 font-medium"
                    aria-sort={active ? (query.dir === "asc" ? "ascending" : "descending") : "none"}
                  >
                    <button
                      type="button"
                      onClick={() => sortBy(column.key)}
                      className={active ? "text-neutral-900" : "hover:text-neutral-800"}
                    >
                      {column.label}
                      {active ? (query.dir === "asc" ? " ↑" : " ↓") : ""}
                    </button>
                  </th>
                )
              })}
              <th className="px-4 py-3 font-medium">Offered</th>
              <th className="px-4 py-3 font-medium">Risk</th>
              <th className="px-4 py-3 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {selected.rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-neutral-500">
                  No invoices match these filters.
                </td>
              </tr>
            ) : (
              selected.rows.map((invoice) => {
                const offered = invoice.unsold ? invoice.offer : invoice.soldPrice
                return (
                  <tr key={invoice.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-3 font-medium text-neutral-900">{invoice.documentId}</td>
                    <td className="px-4 py-3">{invoice.obligor}</td>
                    <td className="px-4 py-3">{formatDateOnly(invoice.issued)}</td>
                    <td className="px-4 py-3">{formatDateOnly(invoice.dueDate)}</td>
                    <td className="px-4 py-3 tabular-nums">
                      <MoneyGroup rows={[{ amount: invoice.faceValue, currency: invoice.currency }]} rate={rate} compact />
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {offered === null ? (
                        "—"
                      ) : (
                        <MoneyGroup rows={[{ amount: offered, currency: invoice.currency }]} rate={rate} compact />
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{invoice.riskScore}</td>
                    <td className="px-4 py-3">
                      {!invoice.unsold ? (
                        <span className="text-xs font-medium text-emerald-800">Sold</span>
                      ) : !invoice.repaid ? (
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
                          label={
                            auctionPastDeadline(invoice.auctionStatus, invoice.auctionDeadline)
                              ? "Auction expired"
                              : invoice.auctionStatus === "open" ||
                                  invoice.auctionStatus === "accepting" ||
                                  invoice.auctionStatus === "submitted"
                                ? "Auction"
                                : invoice.auctionStatus === "setup_pending"
                                  ? "Sign setup"
                                  : "Request quotes"
                          }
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
            <button
              type="button"
              onClick={() => setQuery((current) => ({ ...current, page: selected.page - 1 }))}
              className="font-medium text-neutral-900 underline"
            >
              Previous
            </button>
          ) : (
            <span className="text-neutral-400">Previous</span>
          )}
          {selected.page < selected.pageCount ? (
            <button
              type="button"
              onClick={() => setQuery((current) => ({ ...current, page: selected.page + 1 }))}
              className="font-medium text-neutral-900 underline"
            >
              Next
            </button>
          ) : (
            <span className="text-neutral-400">Next</span>
          )}
        </div>
      </div>
    </div>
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
