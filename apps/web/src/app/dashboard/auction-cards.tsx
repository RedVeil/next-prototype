"use client"

import { useEffect, useState } from "react"
import { cents, proceedsCentsFromRlusd } from "@/auction/price"
import { Badge } from "@/app/ui/badge"
import { Button } from "@/app/ui/button"
import { Card } from "@/app/ui/card"
import { Dialog } from "@/app/ui/dialog"
import { Chevron } from "@/app/ui/icons"
import type { AuctionCard, AuctionInvoiceFacts } from "./panels"
import { AcceptSigner, BidSigner, CloseSigner, SetupSigner } from "../portal/auction-sign"
import { formatAmount } from "../portal/format"
import { BidFacts, InvoiceFacts, type InvoiceRecord } from "../portal/invoice-record"
import { useLocalDate } from "../portal/local-date"
import { MoneyGroup } from "../portal/money-value"

const SELLER_STATE = {
  pending: "Pending",
  active: "Active",
  ended: "Ended",
  settling: "Settling",
} as const

const INVESTOR_STATE = {
  bid: "Bid",
  none: "No bid",
  declined: "Declined",
} as const

function useClock(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [enabled])
  return now
}

function timeLeft(deadline: string | null, now: number) {
  if (!deadline) return "—"
  const remaining = new Date(deadline).getTime() - now
  if (remaining <= 0) return "Ended"
  const hours = Math.floor(remaining / 3_600_000)
  const minutes = Math.floor((remaining % 3_600_000) / 60_000)
  const seconds = Math.floor((remaining % 60_000) / 1000)
  return `${hours}h ${minutes}m ${seconds}s`
}

function ended(deadline: string | null, now: number) {
  return Boolean(deadline) && new Date(deadline ?? "").getTime() <= now
}

function auctionLive(row: AuctionCard, now: number) {
  if (row.kind === "seller") return sellerPhase(row, now) === "active"
  return row.roundStatus === "open" && !ended(row.deadline, now)
}

function facts(id: string, invoice: AuctionInvoiceFacts): InvoiceRecord {
  return {
    id,
    documentId: invoice.documentId,
    customer: invoice.customer,
    customerId: invoice.customerId || undefined,
    goods: invoice.goods,
    issued: invoice.issued,
    dueDate: invoice.dueDate,
    repaid: invoice.repaid,
    repaidOn: invoice.repaidOn,
    faceValue: invoice.faceValue,
    currency: invoice.currency,
    price: invoice.price,
    tenorFrom: invoice.tenorFrom,
    saleRate: invoice.saleRate,
  }
}

function parseRlusd(value: string) {
  const parsed = Number(value.replace(/,/g, "").trim())
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return parsed
}

function bidProceeds(rlusd: number | null, currency: string, rate: number | null) {
  if (rlusd === null) return null
  const code = currency.trim().toUpperCase()
  const fx = code === "BRL" ? rate : code === "USD" || code === "RLUSD" ? 1 : null
  if (fx === null || fx <= 0) return null
  try {
    return proceedsCentsFromRlusd(cents(rlusd), fx, currency) / 100
  } catch {
    return null
  }
}

export function AuctionCards({
  rows,
  rate,
  onChanged,
}: {
  rows: AuctionCard[]
  rate: number | null
  onChanged: () => void
}) {
  if (rows.length === 0) return <p className="text-sm text-neutral-500">No active auctions.</p>
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <AuctionCardView key={`${row.kind}:${row.id}`} row={row} rate={rate} onChanged={onChanged} />
      ))}
    </ul>
  )
}

function sellerPhase(row: Extract<AuctionCard, { kind: "seller" }>, now: number) {
  if (row.phase === "pending" || row.phase === "settling") return row.phase
  if (ended(row.deadline, now)) return "ended" as const
  return "active" as const
}

function badgeTone(state: string): "positive" | "warning" | "danger" | "neutral" {
  if (state === "Active" || state === "Bid") return "positive"
  if (state === "Pending" || state === "Settling") return "warning"
  if (state === "Declined") return "danger"
  return "neutral"
}

function actionLabel(row: AuctionCard, now: number) {
  if (row.kind === "seller") {
    const phase = sellerPhase(row, now)
    if (phase === "pending") return row.pendingLedger ? "Check" : "Set up"
    if (phase === "settling") return "Check"
    if (phase === "ended") return "Close"
    return "Interact"
  }
  const live = row.roundStatus === "open" && row.bidState !== "declined" && !ended(row.deadline, now)
  if (!live) return null
  return row.bidState === "bid" ? "Adjust" : "Respond"
}

function AuctionCardView({ row, rate, onChanged }: { row: AuctionCard; rate: number | null; onChanged: () => void }) {
  const today = useLocalDate()
  const now = useClock(Boolean(row.deadline))
  const [open, setOpen] = useState(false)
  const [acting, setActing] = useState(false)
  const state = row.kind === "seller" ? SELLER_STATE[sellerPhase(row, now)] : INVESTOR_STATE[row.bidState]
  const bidAmount = row.kind === "investor" ? row.bidRlusd : row.bestRlusd
  const bidLabel = row.kind === "investor" ? "Your bid" : "Best bid"
  const currencyCode = row.currency.trim().toUpperCase() || row.currency
  const localBid = row.kind === "investor" ? bidProceeds(bidAmount, row.currency, rate) : row.bestProceeds
  const label = actionLabel(row, now)
  const live = auctionLive(row, now)
  const summary = `${timeLeft(row.deadline, now)} · ${state}`

  return (
    <Card as="li">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-neutral-500 tabular-nums">{timeLeft(row.deadline, now)}</p>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            className="mt-1 inline-flex items-center gap-1.5 text-left text-lg font-semibold tracking-tight text-neutral-900"
          >
            {row.title}
            <Chevron open={open} />
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone={badgeTone(state)}>{state}</Badge>
            {row.kind === "seller" ? (
              <span className="text-sm text-neutral-500">
                {row.responses}/{row.invited} responses
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-5">
          {label ? (
            <Button size="lg" onClick={() => setActing(true)}>
              {label}
            </Button>
          ) : null}
          <div className="flex items-center">
            <div className="text-right">
              <p className="text-sm text-neutral-500">Value</p>
              <div className="mt-1 text-base font-semibold tabular-nums">
                <MoneyGroup rows={[{ amount: row.faceValue, currency: row.currency }]} rate={rate} />
              </div>
            </div>
            <div className="mx-4 w-px self-stretch bg-border" />
            <div className="text-right">
              <p className="text-sm text-neutral-500">{bidLabel}</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                {bidAmount === null ? "—" : `${formatAmount(bidAmount)} RLUSD`}
              </p>
              {bidAmount !== null && currencyCode !== "RLUSD" ? (
                <p className="mt-1 text-sm font-normal tabular-nums text-neutral-500">
                  {localBid === null ? "—" : `${formatAmount(localBid)} ${currencyCode}`}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      {open ? <InvoiceFacts row={facts(row.id, row.invoice)} rate={rate} today={today} showSale={!live} /> : null}
      {acting && label ? (
        <Dialog title={row.title} description={summary} onClose={() => setActing(false)}>
          {row.kind === "seller" ? (
            <>
              <div className="rounded-lg border border-border bg-neutral-50 p-4">
                <InvoiceFacts row={facts(row.id, row.invoice)} rate={rate} today={today} stacked showSale={!live} />
                <div className="mt-4 border-t border-border pt-4">
                  <BidFacts
                    face={row.faceValue}
                    currency={row.currency}
                    due={row.invoice.dueDate}
                    today={today}
                    rlusd={row.bestRlusd}
                    proceeds={row.bestProceeds}
                  />
                </div>
              </div>
              <div className="mt-4">
                <SellerActions
                  row={row}
                  phase={sellerPhase(row, now)}
                  onChanged={onChanged}
                  onInteract={() => setActing(false)}
                />
              </div>
            </>
          ) : (
            <InvestorOffer
              row={row}
              rate={rate}
              today={today}
              showSale={!live}
              onChanged={onChanged}
              onInteract={() => setActing(false)}
            />
          )}
        </Dialog>
      ) : null}
    </Card>
  )
}

function SellerActions({
  row,
  phase,
  onChanged,
  onInteract,
}: {
  row: Extract<AuctionCard, { kind: "seller" }>
  phase: "pending" | "active" | "ended" | "settling"
  onChanged: () => void
  onInteract: () => void
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      {phase === "pending" ? (
        <SetupSigner
          invoiceId={row.id}
          roundId={row.roundId}
          pendingLedger={row.pendingLedger}
          onChanged={onChanged}
          onInteract={onInteract}
          className=""
        />
      ) : null}
      {phase === "active" ? (
        <>
          <AcceptSigner
            roundId={row.roundId}
            disabled={row.bestRlusd === null}
            label="Accept"
            onChanged={onChanged}
            onInteract={onInteract}
            className=""
          />
          <CloseSigner
            roundId={row.roundId}
            pendingLedger={row.closeSigned}
            onChanged={onChanged}
            label="Close Auction"
            variant="secondary"
            onInteract={onInteract}
            className=""
          />
        </>
      ) : null}
      {phase === "ended" ? (
        <CloseSigner
          roundId={row.roundId}
          pendingLedger={row.closeSigned}
          onChanged={onChanged}
          onInteract={onInteract}
          label="Close Auction"
          className=""
        />
      ) : null}
      {phase === "settling" ? (
        <AcceptSigner roundId={row.roundId} pendingLedger onChanged={onChanged} onInteract={onInteract} className="" />
      ) : null}
    </div>
  )
}

function InvestorOffer({
  row,
  rate,
  today,
  showSale,
  onChanged,
  onInteract,
}: {
  row: Extract<AuctionCard, { kind: "investor" }>
  rate: number | null
  today: string
  showSale: boolean
  onChanged: () => void
  onInteract: () => void
}) {
  const [draft, setDraft] = useState(row.defaultRlusd === null ? "" : formatAmount(row.defaultRlusd))
  useEffect(() => {
    setDraft(row.defaultRlusd === null ? "" : formatAmount(row.defaultRlusd))
  }, [row.defaultRlusd])
  const rlusd = parseRlusd(draft)
  const signed = row.bidState === "bid" && row.offerId
  return (
    <>
      <div className="rounded-lg border border-border bg-neutral-50 p-4">
        <InvoiceFacts row={facts(row.id, row.invoice)} rate={rate} today={today} stacked showSale={showSale} />
        <div className="mt-4 border-t border-border pt-4">
          <BidFacts
            label="Your bid"
            face={row.faceValue}
            currency={row.currency}
            due={row.invoice.dueDate}
            today={today}
            rlusd={rlusd}
            proceeds={bidProceeds(rlusd, row.currency, rate)}
            amount={draft}
            onAmount={setDraft}
          />
        </div>
      </div>
      <BidSigner
        invitationId={row.id}
        canSign={!signed}
        offerId={signed ? row.offerId : null}
        amount={rlusd}
        layout="card"
        className="mt-4"
        onChanged={onChanged}
        onInteract={onInteract}
      />
    </>
  )
}
