"use client"

import { useState } from "react"
import { InvestorBidDialog } from "../portal/bid-dialog"
import { CompanyProfileView } from "../portal/company-profile"
import { InvestorInvitations } from "../portal/investor-invitations"
import type { CompanyProfile } from "../portal/market-data"
import { MarketExplorer } from "../portal/market-explorer"
import { loadCompanyPanel, loadMarketPanel } from "./panels"

type MarketPayload = Awaited<ReturnType<typeof loadMarketPanel>>

export function MarketTab({ initial, viewAddress }: { initial: MarketPayload; viewAddress?: string }) {
  const [payload, setPayload] = useState(initial)
  const [company, setCompany] = useState<CompanyProfile | null>(null)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [bidId, setBidId] = useState<string | null>(null)

  async function apply(query: MarketPayload["query"]) {
    setPending(true)
    setError("")
    try {
      setPayload(await loadMarketPanel(query, viewAddress))
      setCompany(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The market could not be loaded.")
    } finally {
      setPending(false)
    }
  }

  async function openCompany(id: string) {
    setPending(true)
    setError("")
    try {
      setCompany(await loadCompanyPanel(id, viewAddress))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That company could not be loaded.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {company ? (
        <CompanyProfileView profile={company} onBack={() => setCompany(null)} />
      ) : (
        <>
          <InvestorInvitations notices={payload.invitations.notices} rows={payload.invitations.rows} onOpen={setBidId} />
          <MarketExplorer
            query={payload.query}
            data={payload.data}
            pending={pending}
            onApply={(query) => void apply(query)}
            onCompany={(id) => void openCompany(id)}
          />
        </>
      )}
      {bidId ? (
        <InvestorBidDialog key={bidId} invitationId={bidId} onClose={() => setBidId(null)} onChanged={() => void apply(payload.query)} />
      ) : null}
    </div>
  )
}
