"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { daysUntilDue } from "@/app/match/match"
import { Button } from "@/app/ui/button"
import { Select } from "@/app/ui/select"
import { Dialog } from "@/app/ui/dialog"
import { BucketForm } from "../portal/bucket-form"
import { deletePortalBucket, setPortalBucketStatus } from "../portal/dashboard-actions"
import type { DashboardBucket, DashboardPosition, InvestorBuckets } from "../portal/investor-data"
import { CompanyBooksView } from "../portal/company-stats-view"
import { Buckets, History, Positions } from "../portal/investor-dashboard"
import { AddInvoiceButton } from "../portal/seller-controls"
import { useLocalDate } from "../portal/local-date"
import { SellerInvoices } from "../portal/seller-invoices"
import { parseSellerQuery, sellerFiltersActive, sellerInvoiceMatches, type SellerSale } from "../portal/seller-query"
import { useProcessSettled } from "../portal/process-tracker"
import { AuctionCards } from "./auction-cards"
import { MarketTab } from "./market-tab"
import {
  loadAuctionsPanel,
  loadHistoryPanel,
  loadInvoicesPanel,
  loadMandatesPanel,
  loadMarketPanel,
  loadPortfolioPanel,
  loadStatsPanel,
} from "./panels"

type TabId = "auctions" | "market" | "mandates" | "invoices" | "history" | "portfolio" | "stats"

type Cache = {
  auctions?: Awaited<ReturnType<typeof loadAuctionsPanel>>
  mandates?: Awaited<ReturnType<typeof loadMandatesPanel>>
  invoices?: Awaited<ReturnType<typeof loadInvoicesPanel>>
  market?: Awaited<ReturnType<typeof loadMarketPanel>>
  history?: Awaited<ReturnType<typeof loadHistoryPanel>>
  portfolio?: Awaited<ReturnType<typeof loadPortfolioPanel>>
  stats?: Awaited<ReturnType<typeof loadStatsPanel>>
}

const LOADERS = {
  auctions: loadAuctionsPanel,
  mandates: loadMandatesPanel,
  invoices: loadInvoicesPanel,
  market: loadMarketPanel,
  history: loadHistoryPanel,
  portfolio: loadPortfolioPanel,
  stats: loadStatsPanel,
} as const

export function DashboardTabs({
  investor,
  seller,
  viewAddress,
}: {
  investor: boolean
  seller: boolean
  viewAddress?: string
}) {
  const tabs: { id: TabId; label: string }[] = [
    { id: "auctions", label: "Active auctions" },
    ...(investor ? [{ id: "market" as const, label: "Market" }] : []),
    ...(investor ? [{ id: "mandates" as const, label: "Mandates" }] : []),
    ...(seller ? [{ id: "invoices" as const, label: "Invoices" }] : []),
    { id: "history", label: "History" },
    ...(investor ? [{ id: "portfolio" as const, label: "Portfolio" }] : []),
    { id: "stats", label: "Stats" },
  ]
  const [active, setActive] = useState<TabId>("auctions")
  const [cache, setCache] = useState<Cache>({})
  const [pending, setPending] = useState<TabId | null>("auctions")
  const [errors, setErrors] = useState<Partial<Record<TabId, string>>>({})
  const ticket = useRef<Partial<Record<TabId, number>>>({})
  const stored = useRef<Cache>({})
  const settled = useProcessSettled()
  const seenSettled = useRef(settled)
  const reloadAuctions = useRef<() => void>(() => {})
  const reloadInvoices = useRef<() => void>(() => {})

  async function open(tab: TabId, focus = true) {
    if (focus) setActive(tab)
    const next = (ticket.current[tab] ?? 0) + 1
    ticket.current[tab] = next
    if (stored.current[tab] === undefined) setPending(tab)
    try {
      const result =
        tab === "market" ? await loadMarketPanel(undefined, viewAddress) : await LOADERS[tab](viewAddress)
      if (ticket.current[tab] !== next) return
      stored.current = { ...stored.current, [tab]: result }
      setCache(stored.current)
      setErrors((current) => {
        if (!current[tab]) return current
        const copy = { ...current }
        delete copy[tab]
        return copy
      })
    } catch (error) {
      if (ticket.current[tab] !== next) return
      setErrors((current) => ({
        ...current,
        [tab]: error instanceof Error ? error.message : "This section could not be loaded.",
      }))
    } finally {
      if (ticket.current[tab] === next) setPending((current) => (current === tab ? null : current))
    }
  }

  reloadAuctions.current = () => {
    void open("auctions", false)
  }

  reloadInvoices.current = () => {
    if (!seller || stored.current.invoices === undefined) return
    void open("invoices", false)
  }

  useEffect(() => {
    void open("auctions")
  }, [])

  useEffect(() => {
    if (seenSettled.current === settled) return
    seenSettled.current = settled
    reloadAuctions.current()
    reloadInvoices.current()
  }, [settled])

  const selected = active ? cache[active] : undefined

  return (
    <section>
      <div className="flex gap-1 rounded-lg border border-border bg-white p-1" role="tablist">
        {tabs.map((tab) => {
          const chosen = tab.id === active
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={chosen}
              onClick={() => void open(tab.id)}
              className={`min-w-0 flex-1 rounded-md px-2 py-2 text-center text-sm leading-5 break-words ${
                chosen
                  ? "bg-background font-semibold text-neutral-900 shadow-inner"
                  : "font-medium text-neutral-600 hover:bg-background hover:text-neutral-900"
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
      <div className="pt-5" role="tabpanel">
        {active && errors[active] ? <p className="mb-4 text-sm text-red-700">{errors[active]}</p> : null}
        {active && pending === active && selected === undefined ? <p className="text-sm text-neutral-500">Loading…</p> : null}
        {active === "auctions" && cache.auctions ? (
          <AuctionCards rows={cache.auctions.rows} rate={cache.auctions.usdRate} onChanged={() => void open("auctions", false)} />
        ) : null}
        {active === "market" && cache.market ? <MarketTab initial={cache.market} viewAddress={viewAddress} /> : null}
        {active === "mandates" && cache.mandates ? (
          <Mandates data={cache.mandates} onChanged={() => void open("mandates")} />
        ) : null}
        {active === "invoices" && cache.invoices ? (
          <SellerInvoices
            invoices={cache.invoices.invoices}
            rate={cache.invoices.usdRate}
            auctionHours={cache.invoices.auctionHours}
            intro={false}
            onChanged={() => void open("invoices")}
            actions={
              <AddInvoiceButton organisations={cache.invoices.organisations} label="Upload Invoice" variant="secondary" />
            }
          />
        ) : null}
        {active === "history" && cache.history ? <History items={cache.history.items} rate={cache.history.usdRate} /> : null}
        {active === "portfolio" && cache.portfolio ? (
          <PortfolioSections
            outstanding={cache.portfolio.outstanding}
            repaid={cache.portfolio.repaid}
            rate={cache.portfolio.usdRate ?? null}
          />
        ) : null}
        {active === "stats" && cache.stats ? <CompanyBooksView books={cache.stats.books} inset={false} /> : null}
      </div>
    </section>
  )
}

function isOverdue(today: string, dueDate: string) {
  const days = daysUntilDue(today, dueDate)
  return days !== null && days < 0
}

function PortfolioSections({
  outstanding,
  repaid,
  rate,
}: {
  outstanding: DashboardPosition[] | undefined
  repaid: DashboardPosition[] | undefined
  rate: number | null
}) {
  const today = useLocalDate()
  const [draft, setDraft] = useState({ q: "", sale: "all" as SellerSale })
  const [query, setQuery] = useState({ q: "", sale: "all" as SellerSale })
  const open = outstanding ?? []
  const settled = repaid ?? []
  const searchable = open.length + settled.length > 0
  const filtersActive = sellerFiltersActive({ ...query, offer: "any", sort: "issued", dir: "desc", page: 1 })

  function matches(row: DashboardPosition) {
    return sellerInvoiceMatches(
      {
        documentId: row.documentId,
        obligor: row.customer,
        issued: row.issued,
        dueDate: row.dueDate,
        faceValue: row.faceValue,
        unsold: false,
        auctionStatus: null,
      },
      { ...query, offer: "any" },
    )
  }

  const current = open.filter((row) => !isOverdue(today, row.dueDate) && matches(row))
  const overdue = open.filter((row) => isOverdue(today, row.dueDate) && matches(row))
  const settledRows = settled.filter(matches)

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = parseSellerQuery({ q: draft.q, sale: draft.sale })
    setQuery({ q: parsed.q, sale: parsed.sale })
  }

  function clear() {
    setDraft({ q: "", sale: "all" })
    setQuery({ q: "", sale: "all" })
  }

  return (
    <div>
      {searchable ? (
        <form onSubmit={onSearch} className="flex flex-wrap items-center gap-3">
          <input
            name="q"
            value={draft.q}
            onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, q: event.target.value }))}
            placeholder="Invoice or customer"
            aria-label="Search invoices"
            className="h-10 w-64 max-w-full rounded-md border border-border bg-white px-3 text-sm"
          />
          <Select
            name="sale"
            value={draft.sale}
            onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, sale: event.target.value as SellerSale }))}
            aria-label="Sale status"
          >
            <option value="all">All sales</option>
            <option value="unsold">Unsold</option>
            <option value="sold">Sold</option>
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
      ) : null}
      <PortfolioSection title="Outstanding" positions={current} hadRows={open.some((row) => !isOverdue(today, row.dueDate))} rate={rate} />
      <PortfolioSection title="Overdue" positions={overdue} hadRows={open.some((row) => isOverdue(today, row.dueDate))} rate={rate} />
      <PortfolioSection title="Repaid" positions={settledRows} hadRows={settled.length > 0} rate={rate} />
    </div>
  )
}

function PortfolioSection({
  title,
  positions,
  hadRows,
  rate,
}: {
  title: string
  positions: DashboardPosition[]
  hadRows: boolean
  rate: number | null
}) {
  return (
    <section className="mt-8">
      <h3 className="text-sm font-semibold tracking-tight text-neutral-900">{title}</h3>
      <div className="mt-3">
        {positions.length === 0 ? (
          <p className="text-sm text-neutral-500">{hadRows ? "No invoices match these filters." : "No invoices."}</p>
        ) : (
          <Positions positions={positions} rate={rate} />
        )}
      </div>
    </section>
  )
}

function Mandates({ data, onChanged }: { data: InvestorBuckets; onChanged: () => void }) {
  const [editor, setEditor] = useState<DashboardBucket | "create" | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onStatus(id: string, status: "active" | "paused") {
    const result = await setPortalBucketStatus(id, status)
    if (result?.error) setError(result.error)
    else {
      setError(null)
      onChanged()
    }
  }

  return (
    <div>
      {error ? <p className="mb-4 text-sm text-red-700">{error}</p> : null}
      <Buckets
        buckets={data.buckets}
        features={data.features}
        onCreate={() => setEditor("create")}
        onEdit={setEditor}
        onDelete={setDeleteId}
        onStatus={onStatus}
      />
      {deleteId ? (
        <Dialog title="Delete this mandate?" description="This removes the mandate." onClose={() => setDeleteId(null)}>
          <div className="flex justify-end gap-3">
            <Button variant="quiet" onClick={() => setDeleteId(null)}>
              Cancel
            </Button>
            <button
              type="button"
              onClick={() => {
                const id = deleteId
                setDeleteId(null)
                void deletePortalBucket(id).then((result) => {
                  if (result?.error) setError(result.error)
                  else {
                    setError(null)
                    onChanged()
                  }
                })
              }}
              className="h-10 rounded-md bg-red-700 px-4 text-sm font-medium text-white"
            >
              Delete
            </button>
          </div>
        </Dialog>
      ) : null}
      {editor ? (
        <Dialog
          wide
          title={editor === "create" ? "Create mandate" : "Edit mandate"}
          description="These terms decide which invoices are offered to this mandate."
          onClose={() => setEditor(null)}
        >
          <BucketForm
            bucket={editor === "create" ? null : editor}
            features={data.features}
            onSaved={() => {
              setEditor(null)
              onChanged()
            }}
          />
        </Dialog>
      ) : null}
    </div>
  )
}

