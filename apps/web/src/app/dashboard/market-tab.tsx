"use client"

import { useState } from "react"
import { MarketExplorer } from "../portal/market-explorer"
import { loadMarketPanel } from "./panels"

type MarketPayload = Awaited<ReturnType<typeof loadMarketPanel>>

export function MarketTab({ initial, viewAddress }: { initial: MarketPayload; viewAddress?: string }) {
  const [payload, setPayload] = useState(initial)
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  async function apply(query: MarketPayload["query"]) {
    setPending(true)
    setError("")
    try {
      setPayload(await loadMarketPanel(query, viewAddress))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The market could not be loaded.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <MarketExplorer query={payload.query} data={payload.data} pending={pending} onApply={(query) => void apply(query)} />
    </div>
  )
}
