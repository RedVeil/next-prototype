"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { Card } from "@/app/ui/card"
import { Fact as FactRow } from "@/app/ui/fact"
import { CompanyStatsLink } from "./company-stats-modal"
import { formatAmount, formatApr, formatDateOnly, formatInvoiceDuration, type InvoiceDurationTone } from "./format"
import { invoiceDiscount } from "./invoice-discount"
import { MoneyGroup } from "./money-value"

export type InvoiceSortKey =
  | "invoice"
  | "customer"
  | "goods"
  | "issued"
  | "duration"
  | "value"
  | "sell"
  | "discount"
  | "buckets"

export type InvoiceRecord = {
  id: string
  documentId: string
  customer: string
  customerId?: string
  goods: string
  issued: string
  dueDate: string
  repaid: boolean
  repaidOn: string | null
  faceValue: number
  currency: string
  price: number | null
  tenorFrom: string | null
  saleRate: number | null
  status?: ReactNode
  buckets?: string[]
  buyer?: string | null
}

const TIP = {
  customer: "The Obligor of the invoice",
  goods: "The good/service provided",
  issued: "The Issue Date and repayment due date",
  value: "The invoice amount in local currency and USD",
  sell: "Price the invoice was sold at",
  discount: "The discount that was paid in percentage and the resulting annualised APY",
}

const COLUMNS: { key: InvoiceSortKey; label: string }[] = [
  { key: "invoice", label: "Invoice" },
  { key: "customer", label: "Customer" },
  { key: "goods", label: "Goods" },
  { key: "issued", label: "Issued / Due" },
  { key: "duration", label: "Duration" },
  { key: "value", label: "Value" },
  { key: "sell", label: "Sell price" },
  { key: "discount", label: "Discount" },
]

export function InvoiceRecordTable({
  rows,
  rate,
  today,
  showStatus = false,
  showBuckets = false,
  sort,
  dir = "asc",
  onSort,
  empty,
}: {
  rows: InvoiceRecord[]
  rate: number | null
  today: string
  showStatus?: boolean
  showBuckets?: boolean
  sort?: InvoiceSortKey
  dir?: "asc" | "desc"
  onSort?: (key: InvoiceSortKey) => void
  empty?: string
}) {
  const columnCount = COLUMNS.length + (showStatus ? 1 : 0) + (showBuckets ? 1 : 0)
  return (
    <Card padding="none" className="overflow-x-auto">
      <table className="w-max min-w-full text-left text-sm">
        <thead className="border-b border-border text-xs tracking-wide text-neutral-500 uppercase">
          <tr>
            {COLUMNS.map((column) => (
              <SortHeader key={column.key} label={column.label} column={column.key} sort={sort} dir={dir} onSort={onSort} />
            ))}
            {showStatus ? <th className="px-3 py-3 font-medium whitespace-nowrap">Status</th> : null}
            {showBuckets ? (
              <SortHeader label="Mandate" column="buckets" sort={sort} dir={dir} onSort={onSort} />
            ) : null}
          </tr>
        </thead>
        <tbody className="[&_td]:align-top">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columnCount} className="px-4 py-8 text-center text-neutral-500">
                {empty ?? "No invoices."}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const durationTitle = durationOf(row, today).title
              const idTitle = documentTitle(row.documentId)
              const mandate = mandateLabel(row.buckets)
              return (
                <tr key={row.id} className="border-b border-border last:border-0">
                  <Tip as="td" text={idTitle} className="px-3 py-3 font-medium whitespace-nowrap text-neutral-900">
                    {invoiceLabel(row.documentId)}
                  </Tip>
                  <Tip as="td" text={TIP.customer} className="max-w-40 truncate px-3 py-3">
                    <CustomerName row={row} />
                  </Tip>
                  <Tip as="td" text={TIP.goods} className="max-w-36 truncate px-3 py-3">
                    {row.goods || "—"}
                  </Tip>
                  <Tip as="td" text={TIP.issued} className="px-3 py-3 whitespace-nowrap">
                    <IssuedDue issued={row.issued} due={row.dueDate} />
                  </Tip>
                  <Tip as="td" text={durationTitle || undefined} className="px-3 py-3 whitespace-nowrap tabular-nums">
                    <DurationValue row={row} today={today} />
                  </Tip>
                  <Tip as="td" text={TIP.value} className="px-3 py-3 whitespace-nowrap tabular-nums">
                    <MoneyGroup rows={[{ amount: row.faceValue, currency: row.currency }]} rate={displayRate(row, rate)} compact />
                  </Tip>
                  <Tip as="td" text={TIP.sell} className="px-3 py-3 whitespace-nowrap tabular-nums">
                    <PriceValue amount={row.price} currency={row.currency} rate={displayRate(row, rate)} />
                  </Tip>
                  <Tip as="td" text={TIP.discount} className="px-3 py-3 whitespace-nowrap tabular-nums">
                    <DiscountValue row={row} />
                  </Tip>
                  {showStatus ? (
                    <td className="px-3 py-3 whitespace-nowrap">{row.status ?? null}</td>
                  ) : null}
                  {showBuckets ? (
                    <Tip as="td" text={mandateTip(row.buckets, mandate)} className="px-3 py-3 whitespace-nowrap">
                      {mandate}
                    </Tip>
                  ) : null}
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </Card>
  )
}

export function InvoiceFacts({
  row,
  rate,
  today,
  stacked = false,
  showSale = true,
}: {
  row: InvoiceRecord
  rate: number | null
  today: string
  stacked?: boolean
  showSale?: boolean
}) {
  const valueClass = stacked ? "break-words" : "whitespace-nowrap"
  const mandate = mandateLabel(row.buckets)
  return (
    <dl
      className={
        stacked
          ? "grid grid-cols-2 gap-x-6 gap-y-4 text-sm"
          : "mt-4 flex flex-wrap gap-x-6 gap-y-3 border-t border-border pt-4 text-sm"
      }
    >
      <Fact label="Invoice" value={invoiceLabel(row.documentId)} tip={documentTitle(row.documentId)} strong wrap={stacked} />
      <Fact label="Customer" value={<CustomerName row={row} />} tip={TIP.customer} clip={!stacked} wrap={stacked} />
      <Fact label="Goods" value={row.goods || "—"} tip={TIP.goods} clip={!stacked} wrap={stacked} />
      <Tip text={TIP.issued}>
        <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Issued / Due</dt>
        <dd className={`mt-1 ${valueClass}`}>
          <IssuedDue issued={row.issued} due={row.dueDate} />
        </dd>
      </Tip>
      <DurationFact row={row} today={today} wrap={stacked} />
      <Tip text={TIP.value}>
        <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Value</dt>
        <dd className={`mt-1 tabular-nums ${valueClass}`}>
          <MoneyGroup rows={[{ amount: row.faceValue, currency: row.currency }]} rate={displayRate(row, rate)} compact />
        </dd>
      </Tip>
      {showSale ? (
        <Tip text={TIP.sell}>
          <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Sell price</dt>
          <dd className={`mt-1 tabular-nums ${valueClass}`}>
            <PriceValue amount={row.price} currency={row.currency} rate={displayRate(row, rate)} />
          </dd>
        </Tip>
      ) : null}
      {showSale ? (
        <Tip text={TIP.discount}>
          <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Discount</dt>
          <dd className={`mt-1 tabular-nums ${valueClass}`}>
            <DiscountValue row={row} />
          </dd>
        </Tip>
      ) : null}
      {row.buckets && row.buckets.length > 0 ? (
        <Fact label="Mandate" value={mandate} tip={mandateTip(row.buckets, mandate)} wrap={stacked} />
      ) : null}
      {row.status ? (
        <div>
          <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Status</dt>
          <dd className={`mt-1 ${valueClass}`}>{row.status}</dd>
        </div>
      ) : null}
    </dl>
  )
}

function SortHeader({
  label,
  column,
  sort,
  dir,
  onSort,
}: {
  label: string
  column: InvoiceSortKey
  sort?: InvoiceSortKey
  dir: "asc" | "desc"
  onSort?: (key: InvoiceSortKey) => void
}) {
  const active = sort === column
  return (
    <th
      className="px-3 py-3 font-medium whitespace-nowrap"
      aria-sort={onSort ? (active ? (dir === "asc" ? "ascending" : "descending") : "none") : undefined}
    >
      {onSort ? (
        <button type="button" onClick={() => onSort(column)} className={active ? "text-neutral-900" : "hover:text-neutral-800"}>
          {label}
          {active ? (dir === "asc" ? " ↑" : " ↓") : ""}
        </button>
      ) : (
        label
      )}
    </th>
  )
}

function CustomerName({ row }: { row: InvoiceRecord }) {
  const name = row.customer || "—"
  if (!row.customerId) return name
  return <CompanyStatsLink id={row.customerId}>{name}</CompanyStatsLink>
}

function invoiceLabel(documentId: string) {
  const id = documentId.trim()
  if (!id) return "—"
  if (id.length <= 8) return id
  return `${id.slice(0, 4)}...${id.slice(-4)}`
}

function documentTitle(documentId: string) {
  const id = documentId.trim()
  return id || undefined
}

function displayRate(row: InvoiceRecord, live: number | null) {
  return row.saleRate ?? live
}

function IssuedDue({ issued, due }: { issued: string; due: string }) {
  return (
    <>
      <div>{formatDateOnly(issued)} -</div>
      <div>{formatDateOnly(due)}</div>
    </>
  )
}

function durationOf(row: InvoiceRecord, today: string) {
  return formatInvoiceDuration({
    today,
    issued: row.issued,
    due: row.dueDate,
    repaid: row.repaid,
    repaidOn: row.repaidOn,
  })
}

function durationClass(tone: InvoiceDurationTone) {
  if (tone === "overdue") return "text-red-700"
  if (tone === "paid") return "text-emerald-700"
  return "text-neutral-900"
}

function DurationValue({ row, today }: { row: InvoiceRecord; today: string }) {
  const duration = durationOf(row, today)
  return <span className={durationClass(duration.tone)}>{duration.text}</span>
}

function DurationFact({ row, today, wrap = false }: { row: InvoiceRecord; today: string; wrap?: boolean }) {
  const duration = durationOf(row, today)
  return (
    <Tip text={duration.title || undefined}>
      <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Duration</dt>
      <dd className={`mt-1 ${wrap ? "break-words" : "whitespace-nowrap"}`}>
        <span className={durationClass(duration.tone)}>{duration.text}</span>
      </dd>
    </Tip>
  )
}

export function BidFacts({
  face,
  currency,
  due,
  today,
  rlusd,
  proceeds,
  label = "Best bid",
  amount,
  onAmount,
}: {
  face: number
  currency: string
  due: string
  today: string
  rlusd: number | null
  proceeds: number | null
  label?: string
  amount?: string
  onAmount?: (value: string) => void
}) {
  const priced: InvoiceRecord = {
    id: "",
    documentId: "",
    customer: "",
    goods: "",
    issued: today,
    dueDate: due,
    repaid: false,
    repaidOn: null,
    faceValue: face,
    currency,
    price: proceeds,
    tenorFrom: proceeds === null ? null : today,
    saleRate: null,
  }
  const code = currency.trim().toUpperCase() || currency
  const editing = onAmount !== undefined
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
      <div>
        <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</dt>
        <dd className="mt-1 break-words tabular-nums">
          {editing ? (
            <label className="flex items-center gap-2">
              <input
                value={amount ?? ""}
                onChange={(event) => onAmount(event.target.value)}
                inputMode="decimal"
                aria-label={`${label} in RLUSD`}
                className="h-9 w-32 rounded-md border border-border bg-white px-2 text-sm text-neutral-900 tabular-nums"
              />
              <span>RLUSD</span>
            </label>
          ) : rlusd === null ? (
            "—"
          ) : (
            <span className="block">{formatAmount(rlusd)} RLUSD</span>
          )}
          {editing || proceeds !== null ? (
            <span className="mt-1 block font-normal tracking-normal text-neutral-500">
              {proceeds === null ? "—" : `${formatAmount(proceeds)} ${code}`}
            </span>
          ) : null}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Discount</dt>
        <dd className="mt-1 break-words tabular-nums">
          <DiscountValue row={priced} />
        </dd>
      </div>
    </dl>
  )
}

function PriceValue({ amount, currency, rate }: { amount: number | null; currency: string; rate: number | null }) {
  if (amount === null) return "—"
  return <MoneyGroup rows={[{ amount, currency }]} rate={rate} compact />
}

function DiscountValue({ row }: { row: InvoiceRecord }) {
  const discount = invoiceDiscount(row.faceValue, row.price, row.tenorFrom, row.dueDate)
  if (!discount || row.faceValue <= 0) return "—"
  return (
    <>
      <div>{formatApr(discount.amount / row.faceValue)}</div>
      {discount.apr === null ? null : <div className="mt-0.5 text-xs text-neutral-500">{formatApr(discount.apr)} APY</div>}
    </>
  )
}

const MANDATE_NAME_LIMIT = 18

export function mandateLabel(names: string[] | undefined) {
  const name = (names ?? []).map((item) => item.trim()).find(Boolean) ?? ""
  if (!name) return "—"
  if (name.length <= MANDATE_NAME_LIMIT) return name
  return `${name.slice(0, MANDATE_NAME_LIMIT - 3)}...`
}

function mandateTip(names: string[] | undefined, shown: string) {
  const full = (names ?? []).map((item) => item.trim()).filter(Boolean).join("\n")
  if (!full || full === shown) return undefined
  return full
}

function Fact({
  label,
  value,
  tip,
  strong = false,
  clip = false,
  wrap = false,
}: {
  label: string
  value: ReactNode
  tip?: string
  strong?: boolean
  clip?: boolean
  wrap?: boolean
}) {
  return (
    <Tip text={tip} className={!wrap && clip ? "max-w-48 min-w-0" : undefined}>
      <FactRow label={label} value={value} strong={strong} clip={clip} wrap={wrap} nowrap={!wrap && !clip} className="contents" />
    </Tip>
  )
}

function Tip({
  as = "div",
  text,
  className,
  children,
}: {
  as?: "td" | "div"
  text?: string
  className?: string
  children: ReactNode
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const timer = useRef<number | null>(null)
  const describedBy = useId()
  const Tag = as

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  useEffect(() => {
    if (!anchor) return
    const hide = () => setAnchor(null)
    window.addEventListener("scroll", hide, true)
    window.addEventListener("resize", hide)
    return () => {
      window.removeEventListener("scroll", hide, true)
      window.removeEventListener("resize", hide)
    }
  }, [anchor])

  function show(target: HTMLElement) {
    if (!text) return
    if (timer.current !== null) window.clearTimeout(timer.current)
    const box = target.getBoundingClientRect()
    timer.current = window.setTimeout(() => setAnchor(box), 300)
  }

  function hide() {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    setAnchor(null)
  }

  return (
    <Tag
      className={[className, text ? "cursor-help" : ""].filter(Boolean).join(" ")}
      onMouseEnter={(event: MouseEvent<HTMLElement>) => show(event.currentTarget)}
      onMouseLeave={hide}
      onMouseDown={hide}
      aria-describedby={text && anchor ? describedBy : undefined}
    >
      {children}
      {text && anchor ? <TipBubble id={describedBy} text={text} anchor={anchor} /> : null}
    </Tag>
  )
}

export function placeTip(
  anchor: { top: number; left: number; bottom: number },
  bubble: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const gap = 6
  const margin = 8
  let left = anchor.left
  let top = anchor.bottom + gap
  if (left + bubble.width > viewport.width - margin) left = viewport.width - margin - bubble.width
  if (left < margin) left = margin
  if (top + bubble.height > viewport.height - margin) {
    const above = anchor.top - gap - bubble.height
    if (above >= margin) top = above
  }
  return { top, left }
}

function TipBubble({ id, text, anchor }: { id: string; text: string; anchor: DOMRect }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState({ top: anchor.bottom + 6, left: anchor.left })

  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    setPlace(
      placeTip(
        anchor,
        { width: node.offsetWidth, height: node.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    )
  }, [anchor, text])

  // The table scroller clips a tip that stays inside the cell, so this one is drawn on the page.
  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      style={{ top: place.top, left: place.left }}
      className="pointer-events-none fixed z-50 max-w-64 rounded-md border border-neutral-200 bg-white px-2.5 py-1.5 text-left text-xs leading-5 font-normal whitespace-pre-line text-neutral-900 shadow-[0_2px_6px_rgba(23,23,23,0.06),0_10px_24px_rgba(23,23,23,0.14)]"
    >
      {text}
    </div>,
    document.body,
  )
}
