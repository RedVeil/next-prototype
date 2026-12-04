"use client"

import { useState, type FormEvent, type ReactNode } from "react"
import { daysUntilDue } from "@/app/match/match"
import { Badge } from "@/app/ui/badge"
import { Button } from "@/app/ui/button"
import { Select } from "@/app/ui/select"
import { InvoiceRecordTable, type InvoiceRecord, type InvoiceSortKey } from "./invoice-record"
import { useLocalDate } from "./local-date"
import { RequestQuotes } from "./request-quotes"
import { auctionPastDeadline } from "./seller-query"
import {
  SELLER_PAGE_SIZE,
  blankSellerQuery,
  parseSellerQuery,
  selectSellerInvoices,
  sellerFiltersActive,
  type SellerQuery,
  type SellerSale,
} from "./seller-query"

export type SellerInvoiceRow = {
  id: string
  documentId: string
  obligor: string
  obligorId: string
  goods: string
  faceValue: number
  currency: string
  riskScore: number
  issued: string
  dueDate: string
  soldPrice: number | null
  soldDate: string | null
  saleRate: number | null
  repaid: boolean
  repaidOn: string | null
  unsold: boolean
  offer: number | null
  auctionStatus: string | null
  auctionDeadline: string | null
}

const COLUMN_SORT: Record<InvoiceSortKey, SellerQuery["sort"] | null> = {
  invoice: "number",
  customer: "customer",
  goods: "goods",
  issued: "issued",
  duration: "duration",
  value: "amount",
  sell: "sell",
  discount: "discount",
  buckets: null,
}

const SORT_COLUMN: Record<SellerQuery["sort"], InvoiceSortKey> = {
  number: "invoice",
  customer: "customer",
  goods: "goods",
  issued: "issued",
  duration: "duration",
  amount: "value",
  sell: "sell",
  discount: "discount",
}

type InvoicePayment = "due" | "overdue" | "paid" | "all"

function isOverdue(today: string, dueDate: string) {
  const days = daysUntilDue(today, dueDate)
  return days !== null && days < 0
}

function paymentOf(invoice: SellerInvoiceRow, today: string): Exclude<InvoicePayment, "all"> {
  if (invoice.repaid) return "paid"
  return isOverdue(today, invoice.dueDate) ? "overdue" : "due"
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
  const [draft, setDraft] = useState({ q: "", sale: "all" as SellerSale, payment: "due" as InvoicePayment })
  const [payment, setPayment] = useState<InvoicePayment>("due")
  const today = useLocalDate()
  const filtersActive = sellerFiltersActive(query) || payment !== "due"

  if (invoices.length === 0) return <EmptyInvoices actions={actions} />

  const tables =
    payment === "all"
      ? [
          {
            title: "Current Invoices",
            rows: invoices.filter((invoice) => !isOverdue(today, invoice.dueDate)),
            page: query.page,
            emptyNone: "No current invoices.",
            onPage: (page: number) => setQuery((currentQuery) => ({ ...currentQuery, page })),
          },
          {
            title: "Past Invoices",
            rows: invoices.filter((invoice) => isOverdue(today, invoice.dueDate)),
            page: overduePage,
            emptyNone: "No past invoices.",
            onPage: setOverduePage,
          },
        ]
      : [
          {
            title: payment === "due" ? "Due" : payment === "overdue" ? "Overdue" : "Paid",
            rows: invoices.filter((invoice) => paymentOf(invoice, today) === payment),
            page: query.page,
            emptyNone: payment === "due" ? "No due invoices." : payment === "overdue" ? "No overdue invoices." : "No paid invoices.",
            onPage: (page: number) => setQuery((currentQuery) => ({ ...currentQuery, page })),
          },
        ]

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = parseSellerQuery({ q: draft.q, sale: draft.sale })
    setPayment(draft.payment)
    setOverduePage(1)
    setQuery((currentQuery) => ({ ...currentQuery, q: parsed.q, sale: parsed.sale, offer: "any", page: 1 }))
  }

  function clear() {
    setDraft({ q: "", sale: "all", payment: "due" })
    setPayment("due")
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
          <p className="mt-2 text-sm text-neutral-500">Current invoices, then past invoices.</p>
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
          <Select
            name="sale"
            value={draft.sale}
            onChange={(event) => setDraft((current) => ({ ...current, sale: event.target.value as SellerSale }))}
            aria-label="Sale status"
          >
            <option value="all">All sales</option>
            <option value="unsold">Unsold</option>
            <option value="sold">Sold</option>
          </Select>
          <Select
            name="payment"
            value={draft.payment}
            onChange={(event) => setDraft((current) => ({ ...current, payment: event.target.value as InvoicePayment }))}
            aria-label="Due status"
          >
            <option value="due">Due</option>
            <option value="overdue">Overdue</option>
            <option value="paid">Paid</option>
            <option value="all">All</option>
          </Select>
          <Button type="submit" variant="secondary">
            Search
          </Button>
          {filtersActive ? (
            <button type="button" onClick={clear} className="text-sm font-medium text-neutral-900 underline">
              Clear
            </button>
          ) : null}
        </form>
        {actions ? <div className="ml-auto shrink-0">{actions}</div> : null}
      </div>
      {tables.map((table) => (
        <InvoiceTable
          key={table.title}
          title={table.title}
          empty={table.rows.length === 0 ? table.emptyNone : "No invoices match these filters."}
          selected={selectSellerInvoices(table.rows, { ...query, page: table.page })}
          today={today}
          rate={rate}
          auctionHours={auctionHours}
          query={query}
          onChanged={onChanged}
          onSort={sortBy}
          onPage={table.onPage}
        />
      ))}
    </div>
  )
}

function sellerRecord(
  invoice: SellerInvoiceRow,
  today: string,
  auctionHours: number,
  rate: number | null,
  onChanged?: () => void,
): InvoiceRecord {
  const price = invoice.unsold ? invoice.offer : invoice.soldPrice
  const label = quoteLabel(invoice)
  const overdue = isOverdue(today, invoice.dueDate)
  const canRequest = invoice.unsold && !invoice.repaid && !(overdue && label === "Request quotes")
  const status = !invoice.unsold ? (
    <Badge tone="positive">Sold</Badge>
  ) : label === "Auction" ? (
    <Badge tone="warning">In Auction</Badge>
  ) : canRequest ? (
    <RequestQuotes
      invoice={{
        id: invoice.id,
        documentId: invoice.documentId,
        customer: invoice.obligor,
        customerId: invoice.obligorId || undefined,
        goods: invoice.goods,
        face: invoice.faceValue,
        currency: invoice.currency,
        issued: invoice.issued,
        due: invoice.dueDate,
        repaid: invoice.repaid,
        repaidOn: invoice.repaidOn,
        price,
        tenorFrom: price === null ? null : invoice.unsold ? today : invoice.soldDate,
        saleRate: invoice.unsold ? null : invoice.saleRate,
      }}
      rate={rate}
      hours={auctionHours}
      onChanged={onChanged}
      label={label}
    />
  ) : overdue ? (
    <Badge tone="neutral">Unsold</Badge>
  ) : null
  return {
    id: invoice.id,
    documentId: invoice.documentId,
    customer: invoice.obligor,
    customerId: invoice.obligorId || undefined,
    goods: invoice.goods,
    issued: invoice.issued,
    dueDate: invoice.dueDate,
    repaid: invoice.repaid,
    repaidOn: invoice.repaidOn,
    faceValue: invoice.faceValue,
    currency: invoice.currency,
    price,
    // An unsold offer has no sale date, so its contracted tenor starts today.
    tenorFrom: price === null ? null : invoice.unsold ? today : invoice.soldDate,
    saleRate: invoice.unsold ? null : invoice.saleRate,
    status,
  }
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
      <div className="mt-3">
        <InvoiceRecordTable
          rows={selected.rows.map((invoice) => sellerRecord(invoice, today, auctionHours, rate, onChanged))}
          rate={rate}
          today={today}
          showStatus
          sort={SORT_COLUMN[query.sort]}
          dir={query.dir}
          onSort={(key) => {
            const next = COLUMN_SORT[key]
            if (next) onSort(next)
          }}
          empty={empty}
        />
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
