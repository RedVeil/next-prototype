"use client"

import { useEffect, useState } from "react"
import { formatAmount, formatDateOnly } from "./format"
import { AcceptSigner, AuctionCountdown, CloseSigner, SetupSigner } from "./auction-sign"
import { loadSellerQuote, type SellerAuction } from "./auction-actions"
import { Dialog } from "./bucket-form"
import { AuctionHoursButton } from "./seller-controls"
import { auctionPastDeadline } from "./seller-query"

export function SellerAuctionPanel({ auction, onChanged }: { auction: SellerAuction; onChanged?: () => void }) {
  const { invoice, round } = auction
  const open = round?.status === "open"
  const expired = auctionPastDeadline(round?.status ?? null, round?.deadline ?? null)
  const settingUp = round?.status === "setup_pending"
  const shownStatus = expired ? "expired" : (round?.status ?? "not started")

  if (invoice.sold) {
    return (
      <p className="text-sm font-medium text-emerald-800">
        Sold for {formatAmount(invoice.soldPrice)} {invoice.currency}.
      </p>
    )
  }

  return (
    <>
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-border bg-white p-4">
          <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Time left</p>
          {round?.deadline && open ? <AuctionCountdown deadline={round.deadline} /> : <p className="mt-2 text-3xl font-semibold">—</p>}
        </div>
        <div className="rounded-lg border border-border bg-white p-4">
          <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Eligible</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{auction.eligibleCount}</p>
        </div>
        <div className="rounded-lg border border-border bg-white p-4">
          <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Responses</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{auction.responseCount}</p>
        </div>
      </section>
      <section className="mt-4 rounded-lg border border-border bg-white p-4">
        <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Best RLUSD bid</p>
        <p className="mt-2 text-3xl font-semibold tabular-nums">{auction.best ? `${formatAmount(auction.best.rlusd)} RLUSD` : "—"}</p>
        {auction.best ? (
          <p className="mt-1 text-sm text-neutral-500">
            Proceeds {formatAmount(auction.best.proceeds)} {auction.best.currency} are display only.
          </p>
        ) : null}
        <p className="mt-2 text-sm text-neutral-500">Auction length {auction.duration} hours. Status {shownStatus}.</p>
        {expired ? (
          <p className="mt-2 text-sm text-neutral-700">
            Expired. Sign to release the tickets, remove the invoice token, and close this auction.
          </p>
        ) : null}
        {round?.failure ? <p className="mt-2 text-sm text-red-700">{round.failure}</p> : null}
        {!round || round.status === "expired" || round.status === "failed" ? (
          <SetupSigner invoiceId={invoice.id} roundId={null} pendingLedger={false} onChanged={onChanged} />
        ) : null}
        {settingUp && round ? (
          <>
            {!round.needsSignature ? (
              <p className="mt-4 text-sm text-neutral-600">
                Setup is signed. Waiting for the ledger to validate — progress is in the toast.
              </p>
            ) : null}
            <SetupSigner
              invoiceId={invoice.id}
              roundId={round.id}
              pendingLedger={!round.needsSignature}
              onChanged={onChanged}
            />
          </>
        ) : null}
        {open && round && auction.best && !expired ? <AcceptSigner roundId={round.id} onChanged={onChanged} /> : null}
        {expired && round ? (
          <CloseSigner roundId={round.id} pendingLedger={round.closeSigned} onChanged={onChanged} />
        ) : null}
        {round?.status === "accepting" || round?.status === "submitted" ? (
          <>
            <p className="mt-4 text-sm text-neutral-600">The signed batch is submitted. This invoice is not sold yet.</p>
            <AcceptSigner roundId={round.id} pendingLedger onChanged={onChanged} />
          </>
        ) : null}
      </section>
    </>
  )
}

function requestingQuotes(auction: SellerAuction) {
  const status = auction.round?.status
  if (!status || status === "expired" || status === "failed") return true
  if (status === "setup_pending" && auction.round?.needsSignature) return true
  return false
}

export type QuoteInvoice = {
  id: string
  documentId: string
  customer: string
  face: number
  currency: string
  risk: number
  issued: string
  due: string
}

function QuoteRequest({ invoice, hours, onChanged }: { invoice: QuoteInvoice; hours: number; onChanged?: () => void }) {
  const [length, setLength] = useState(hours)
  return (
    <div>
      <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-border bg-neutral-50 p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-neutral-500">Customer</dt>
          <dd className="mt-1 font-medium text-neutral-900">{invoice.customer || "—"}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">Amount</dt>
          <dd className="mt-1 font-medium text-neutral-900 tabular-nums">
            {formatAmount(invoice.face)} {invoice.currency}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-500">Issued</dt>
          <dd className="mt-1 font-medium text-neutral-900">{formatDateOnly(invoice.issued)}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">Due</dt>
          <dd className="mt-1 font-medium text-neutral-900">{formatDateOnly(invoice.due)}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">Risk</dt>
          <dd className="mt-1 font-medium text-neutral-900 tabular-nums">{invoice.risk}</dd>
        </div>
      </dl>
      <div className="mt-4 flex items-start justify-between gap-3">
        <p className="text-sm text-neutral-700">Investors have up to {length} hours to bid for your invoice.</p>
        <AuctionHoursButton hours={length} onSaved={setLength} />
      </div>
      <SetupSigner invoiceId={invoice.id} roundId={null} pendingLedger={false} onChanged={onChanged} />
    </div>
  )
}

export function SellerQuoteDialog({
  invoiceId,
  label,
  onClose,
  onChanged,
}: {
  invoiceId: string
  label: string
  onClose: () => void
  onChanged?: () => void
}) {
  const [auction, setAuction] = useState<SellerAuction | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  async function load(replace: boolean) {
    if (replace) {
      setAuction(null)
      setError("")
    }
    setLoading(true)
    try {
      const result = await loadSellerQuote(invoiceId)
      if ("error" in result) {
        if (replace) setAuction(null)
        setError(result.error)
        return
      }
      setError("")
      setAuction(result.auction)
    } catch (cause) {
      if (replace) setAuction(null)
      setError(cause instanceof Error ? cause.message : "The auction could not be loaded.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    void loadSellerQuote(invoiceId).then(
      (result) => {
        if (cancelled) return
        if ("error" in result) setError(result.error)
        else setAuction(result.auction)
        setLoading(false)
      },
      (cause: unknown) => {
        if (cancelled) return
        setError(cause instanceof Error ? cause.message : "The auction could not be loaded.")
        setLoading(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [invoiceId])

  const invoice = auction?.invoice
  const quote = auction ? requestingQuotes(auction) : label !== "Auction" && label !== "Auction expired"
  const title = quote ? "Request Quotes" : invoice?.documentId || label
  const description = quote
    ? invoice
      ? `You are getting quotes from buyers for invoice ${invoice.documentId}.`
      : "Open an auction so buyers can quote this invoice."
    : invoice
      ? `Face ${formatAmount(invoice.face)} ${invoice.currency}. Due ${formatDateOnly(invoice.due)}. The invoice stays unsold until both payments validate.`
      : "This auction is already open."

  return (
    <Dialog title={title} description={description} wide={!quote} onClose={onClose}>
      {loading && !auction ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      {auction && quote ? (
        <QuoteRequest
          invoice={{
            id: auction.invoice.id,
            documentId: auction.invoice.documentId,
            customer: auction.invoice.customer,
            face: auction.invoice.face,
            currency: auction.invoice.currency,
            risk: auction.invoice.risk,
            issued: auction.invoice.issued,
            due: auction.invoice.due,
          }}
          hours={auction.duration}
          onChanged={() => {
            void load(false)
            onChanged?.()
          }}
        />
      ) : null}
      {auction && !quote ? (
        <SellerAuctionPanel
          auction={auction}
          onChanged={() => {
            void load(false)
            onChanged?.()
          }}
        />
      ) : null}
    </Dialog>
  )
}

export function RequestQuotes({
  invoice,
  hours,
  label,
  onChanged,
}: {
  invoice: QuoteInvoice
  hours: number
  label: string
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  const live = label === "Auction" || label === "Auction expired"
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-neutral-900 underline">
        {label}
      </button>
      {open && live ? (
        <SellerQuoteDialog invoiceId={invoice.id} label={label} onClose={() => setOpen(false)} onChanged={onChanged} />
      ) : null}
      {open && !live ? (
        <Dialog
          title="Request Quotes"
          description={`You are getting quotes from buyers for invoice ${invoice.documentId}.`}
          onClose={() => setOpen(false)}
        >
          <QuoteRequest invoice={invoice} hours={hours} onChanged={onChanged} />
        </Dialog>
      ) : null}
    </>
  )
}
