"use client"

import { useEffect, useRef, useState } from "react"
import { daysUntilDue } from "@/app/match/match"
import { InvestorBidDialog } from "../portal/bid-dialog"
import { BucketForm, Dialog } from "../portal/bucket-form"
import { deletePortalBucket, setPortalBucketStatus } from "../portal/dashboard-actions"
import type { DashboardBucket, DashboardPosition, InvestorBuckets } from "../portal/investor-data"
import { Buckets, History, Positions, Stats } from "../portal/investor-dashboard"
import { SellerQuoteDialog } from "../portal/request-quotes"
import { AddInvoiceButton } from "../portal/seller-controls"
import { useLocalDate } from "../portal/local-date"
import { SellerInvoices } from "../portal/seller-invoices"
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

  useEffect(() => {
    void open("auctions")
  }, [])

  const selected = active ? cache[active] : undefined

  return (
    <section>
      <div className="flex border-b border-border" role="tablist">
        {tabs.map((tab) => {
          const chosen = tab.id === active
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={chosen}
              onClick={() => void open(tab.id)}
              className={`-mb-px min-w-0 flex-1 overflow-hidden border-b-2 px-1 pb-3 text-center text-xs font-medium break-words sm:text-sm ${
                chosen ? "border-neutral-900 text-neutral-900" : "border-transparent text-neutral-500"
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
          <AuctionList rows={cache.auctions.rows} onChanged={() => void open("auctions", false)} />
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
            actions={<AddInvoiceButton organisations={cache.invoices.organisations} label="Upload Invoice" />}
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
        {active === "stats" && cache.stats ? <Stats stats={cache.stats.stats} rate={cache.stats.usdRate} /> : null}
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
  const open = outstanding ?? []
  const current = open.filter((row) => !isOverdue(today, row.dueDate))
  const overdue = open.filter((row) => isOverdue(today, row.dueDate))
  return (
    <div className="flex flex-col gap-6">
      <PortfolioSection title="Outstanding" positions={current} rate={rate} />
      <div className="border-t border-border" />
      <PortfolioSection title="Overdue" positions={overdue} rate={rate} />
      <div className="border-t border-border" />
      <PortfolioSection title="Repaid" positions={repaid} rate={rate} />
    </div>
  )
}

function PortfolioSection({
  title,
  positions,
  rate,
}: {
  title: string
  positions: DashboardPosition[] | undefined
  rate: number | null
}) {
  const rows = positions ?? []
  return (
    <section>
      <h2 className="text-sm font-medium text-neutral-500">{title}</h2>
      <div className="mt-3">
        {rows.length === 0 ? <p className="text-sm text-neutral-500">No invoices.</p> : <Positions positions={rows} rate={rate} />}
      </div>
    </section>
  )
}

function AuctionList({
  rows,
  onChanged,
}: {
  rows: { kind: "seller" | "investor"; id: string; title: string; detail: string; status: string }[]
  onChanged: () => void
}) {
  const [sellerId, setSellerId] = useState<string | null>(null)
  const [bidId, setBidId] = useState<string | null>(null)
  if (rows.length === 0) return <p className="text-sm text-neutral-500">No active auctions.</p>
  return (
    <>
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={`${row.kind}:${row.id}`}>
            <button
              type="button"
              onClick={() => {
                if (row.kind === "seller") setSellerId(row.id)
                else setBidId(row.id)
              }}
              className="block w-full rounded-lg border border-border bg-white p-4 text-left hover:border-neutral-400"
            >
              <span className="font-medium">{row.title}</span>
              <span className="mt-1 block text-sm text-neutral-500">
                {row.detail} · {row.status}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {sellerId ? (
        <SellerQuoteDialog key={sellerId} invoiceId={sellerId} label="Auction" onClose={() => setSellerId(null)} onChanged={onChanged} />
      ) : null}
      {bidId ? <InvestorBidDialog key={bidId} invitationId={bidId} onClose={() => setBidId(null)} onChanged={onChanged} /> : null}
    </>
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
        onCreate={() => setEditor("create")}
        onEdit={setEditor}
        onDelete={setDeleteId}
        onStatus={onStatus}
      />
      {deleteId ? (
        <Dialog title="Delete this bucket?" description="This removes the standing mandate." onClose={() => setDeleteId(null)}>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setDeleteId(null)} className="h-10 rounded-md border border-border px-4 text-sm">
              Cancel
            </button>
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
          title={editor === "create" ? "Create investment bucket" : "Edit investment bucket"}
          description="A bucket is a standing mandate. It draws from the same available RLUSD. Country and currency lists can be left blank to match any."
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

