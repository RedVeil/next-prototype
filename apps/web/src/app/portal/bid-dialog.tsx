"use client"

import { useEffect, useState } from "react"
import { loadInvestorQuote } from "./auction-actions"
import { BidSigner } from "./auction-sign"
import { Dialog } from "@/app/ui/dialog"
import { formatAmount } from "./format"

type Bid = Extract<Awaited<ReturnType<typeof loadInvestorQuote>>, { bid: unknown }>["bid"]

export function InvestorBidDialog({
  invitationId,
  onClose,
  onChanged,
}: {
  invitationId: string
  onClose: () => void
  onChanged?: () => void
}) {
  const [bid, setBid] = useState<Bid | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void loadInvestorQuote(invitationId).then(
      (result) => {
        if (cancelled) return
        if ("error" in result) setError(result.error)
        else setBid(result.bid)
        setLoading(false)
      },
      (cause: unknown) => {
        if (cancelled) return
        setError(cause instanceof Error ? cause.message : "The bid could not be loaded.")
        setLoading(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [invitationId])

  const row = bid?.row
  const quote = bid?.quote ?? null
  const apr = row ? `${(row.apr * 100).toLocaleString("en-US", { maximumFractionDigits: 4 })}%` : ""
  const canSign = Boolean(row && row.roundStatus === "open" && row.state === "invited" && row.offerStatus !== "signed" && quote)
  const canCancel = Boolean(row && row.offerStatus === "signed" && row.roundStatus === "open" && row.offerId)

  return (
    <Dialog
      title={row?.bucket ?? "Bid"}
      description={row ? `${row.documentId}. APR starts at ${apr}.` : "The invitation is loading."}
      onClose={onClose}
    >
      {loading && !row ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
      {row ? (
        <>
          <dl className="grid gap-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-500">Face value</dt>
              <dd className="tabular-nums">
                {formatAmount(row.face)} {row.currency}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-500">Discount</dt>
              <dd className="tabular-nums">{quote ? `${formatAmount(quote.discount)} ${row.currency}` : "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-500">Proceeds</dt>
              <dd className="tabular-nums">{quote ? `${formatAmount(quote.proceeds)} ${row.currency}` : "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-neutral-500">RLUSD</dt>
              <dd className="font-medium tabular-nums">{quote ? quote.rlusdText : row.rlusd === null ? "—" : formatAmount(row.rlusd)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-sm text-neutral-500">
            BRL figures are display only. The RLUSD stays in your wallet until the seller accepts, and acceptance can fail if it has been spent.
          </p>
          {row.offerStatus ? <p className="mt-3 text-sm text-neutral-700">Bid status {row.offerStatus}.</p> : null}
          <BidSigner
            invitationId={row.id}
            canSign={canSign}
            offerId={canCancel ? row.offerId : null}
            onChanged={() => {
              onChanged?.()
              setLoading(true)
              void loadInvestorQuote(invitationId).then((result) => {
                if ("error" in result) setError(result.error)
                else {
                  setError("")
                  setBid(result.bid)
                }
                setLoading(false)
              })
            }}
            onInteract={onClose}
          />
        </>
      ) : null}
    </Dialog>
  )
}
