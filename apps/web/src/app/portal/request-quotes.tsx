"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/app/ui/button"
import { Dialog } from "@/app/ui/dialog"
import { Stat } from "@/app/ui/stat"
import { formatAmount, formatDateOnly } from "./format"
import { AcceptSigner, AuctionCountdown, CloseSigner, SetupSigner } from "./auction-sign"
import { loadSellerQuote, type SellerAuction } from "./auction-actions"
import { useProcessSettled } from "./process-tracker"
import { InvoiceFacts, type InvoiceRecord } from "./invoice-record"
import { useLocalDate } from "./local-date"
import { AuctionHoursButton } from "./seller-controls"
import { auctionPastDeadline } from "./seller-query"

export function SellerAuctionPanel({
  auction,
  onChanged,
  onInteract,
}: {
  auction: SellerAuction
  onChanged?: () => void
  onInteract?: () => void
}) {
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
        <Stat
          as="div"
          padding="sm"
          size="lg"
          label="Time left"
          numeric={Boolean(round?.deadline && open)}
          value={round?.deadline && open ? <AuctionCountdown deadline={round.deadline} /> : "—"}
        />
        <Stat as="div" padding="sm" size="lg" label="Eligible" value={auction.eligibleCount} />
        <Stat as="div" padding="sm" size="lg" label="Responses" value={auction.responseCount} />
      </section>
      <Stat
        as="div"
        padding="sm"
        size="lg"
        className="mt-4"
        label="Best RLUSD bid"
        value={auction.best ? `${formatAmount(auction.best.rlusd)} RLUSD` : "—"}
        hint={
          auction.best
            ? `Proceeds ${formatAmount(auction.best.proceeds)} ${auction.best.currency} are display only.`
            : undefined
        }
        hintSize="sm"
      >
        <p className="mt-2 text-sm text-neutral-500">Auction length {auction.duration} hours. Status {shownStatus}.</p>
        {expired ? (
          <p className="mt-2 text-sm text-neutral-700">
            Expired. Sign to release the tickets, remove the invoice token, and close this auction.
          </p>
        ) : null}
        {round?.failure ? <p className="mt-2 text-sm text-red-700">{round.failure}</p> : null}
        {!round || round.status === "expired" || round.status === "failed" ? (
          <SetupSigner invoiceId={invoice.id} roundId={null} pendingLedger={false} onChanged={onChanged} onInteract={onInteract} />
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
              onInteract={onInteract}
            />
          </>
        ) : null}
        {open && round && auction.best && !expired ? (
          <AcceptSigner roundId={round.id} onChanged={onChanged} onInteract={onInteract} />
        ) : null}
        {expired && round ? (
          <CloseSigner roundId={round.id} pendingLedger={round.closeSigned} onChanged={onChanged} onInteract={onInteract} />
        ) : null}
        {round?.status === "accepting" || round?.status === "submitted" ? (
          <>
            <p className="mt-4 text-sm text-neutral-600">The signed batch is submitted. This invoice is not sold yet.</p>
            <AcceptSigner roundId={round.id} pendingLedger onChanged={onChanged} onInteract={onInteract} />
          </>
        ) : null}
      </Stat>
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
  customerId?: string
  goods: string
  face: number
  currency: string
  issued: string
  due: string
  repaid: boolean
  repaidOn: string | null
  price: number | null
  tenorFrom: string | null
  saleRate: number | null
}

function quoteRecord(invoice: QuoteInvoice): InvoiceRecord {
  return {
    id: invoice.id,
    documentId: invoice.documentId,
    customer: invoice.customer,
    customerId: invoice.customerId,
    goods: invoice.goods,
    issued: invoice.issued,
    dueDate: invoice.due,
    repaid: invoice.repaid,
    repaidOn: invoice.repaidOn,
    faceValue: invoice.face,
    currency: invoice.currency,
    price: invoice.price,
    tenorFrom: invoice.tenorFrom,
    saleRate: invoice.saleRate,
  }
}

function QuoteRequest({
  invoice,
  rate,
  hours,
  onChanged,
  onInteract,
}: {
  invoice: QuoteInvoice
  rate: number | null
  hours: number
  onChanged?: () => void
  onInteract?: () => void
}) {
  const [length, setLength] = useState(hours)
  const today = useLocalDate()
  return (
    <div>
      <div className="rounded-lg border border-border bg-neutral-50 p-4">
        <InvoiceFacts row={quoteRecord(invoice)} rate={rate} today={today} stacked />
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <p className="text-sm text-neutral-700">Investors have up to {length} hours to bid for your invoice.</p>
        <AuctionHoursButton hours={length} onSaved={setLength} />
      </div>
      <SetupSigner invoiceId={invoice.id} roundId={null} pendingLedger={false} onChanged={onChanged} onInteract={onInteract} />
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
  const [rate, setRate] = useState<number | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const settled = useProcessSettled()
  const seenSettled = useRef(settled)
  const reload = useRef<() => void>(() => {})

  async function load(replace: boolean) {
    if (replace) {
      setAuction(null)
      setRate(null)
      setError("")
    }
    setLoading(true)
    try {
      const result = await loadSellerQuote(invoiceId)
      if ("error" in result) {
        if (replace) {
          setAuction(null)
          setRate(null)
        }
        setError(result.error)
        return
      }
      setError("")
      setAuction(result.auction)
      setRate(result.rate)
    } catch (cause) {
      if (replace) {
        setAuction(null)
        setRate(null)
      }
      setError(cause instanceof Error ? cause.message : "The auction could not be loaded.")
    } finally {
      setLoading(false)
    }
  }

  reload.current = () => {
    void load(false)
  }

  useEffect(() => {
    if (seenSettled.current === settled) return
    seenSettled.current = settled
    reload.current()
  }, [settled])

  useEffect(() => {
    let cancelled = false
    void loadSellerQuote(invoiceId).then(
      (result) => {
        if (cancelled) return
        if ("error" in result) setError(result.error)
        else {
          setAuction(result.auction)
          setRate(result.rate)
        }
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
    ? undefined
    : invoice
      ? `Face value ${formatAmount(invoice.face)} ${invoice.currency}. Due ${formatDateOnly(invoice.due)}. The invoice stays unsold until both payments validate.`
      : "This auction is already open."

  return (
    <Dialog title={title} description={description} wide={!quote} onClose={onClose}>
      {loading && !auction ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      {auction && quote ? (
        <QuoteRequest
          invoice={quoteInvoice(auction)}
          rate={rate}
          hours={auction.duration}
          onChanged={() => {
            void load(false)
            onChanged?.()
          }}
          onInteract={onClose}
        />
      ) : null}
      {auction && !quote ? (
        <SellerAuctionPanel
          auction={auction}
          onChanged={() => {
            void load(false)
            onChanged?.()
          }}
          onInteract={onClose}
        />
      ) : null}
    </Dialog>
  )
}

function quoteInvoice(auction: SellerAuction): QuoteInvoice {
  const invoice = auction.invoice
  const price = invoice.sold ? invoice.soldPrice : null
  return {
    id: invoice.id,
    documentId: invoice.documentId,
    customer: invoice.customer,
    customerId: invoice.customerId || undefined,
    goods: invoice.goods,
    face: invoice.face,
    currency: invoice.currency,
    issued: invoice.issued,
    due: invoice.due.slice(0, 10),
    repaid: invoice.repaid,
    repaidOn: invoice.repaidOn,
    price,
    tenorFrom: price === null ? null : invoice.soldDate,
    saleRate: invoice.sold ? invoice.saleRate : null,
  }
}

export function RequestQuotes({
  invoice,
  rate,
  hours,
  label,
  onChanged,
}: {
  invoice: QuoteInvoice
  rate: number | null
  hours: number
  label: string
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  const live = label === "Auction" || label === "Auction expired"
  const request = label === "Request quotes"
  return (
    <>
      {request ? (
        <Button size="xs" onClick={() => setOpen(true)}>
          Request Quotes
        </Button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-neutral-900 underline">
          {label}
        </button>
      )}
      {open && live ? (
        <SellerQuoteDialog invoiceId={invoice.id} label={label} onClose={() => setOpen(false)} onChanged={onChanged} />
      ) : null}
      {open && !live ? (
        <Dialog title="Request Quotes" onClose={() => setOpen(false)}>
          <QuoteRequest
            invoice={invoice}
            rate={rate}
            hours={hours}
            onChanged={onChanged}
            onInteract={() => setOpen(false)}
          />
        </Dialog>
      ) : null}
    </>
  )
}
