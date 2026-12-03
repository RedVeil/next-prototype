import { ProcessTracker } from "../portal/process-tracker"
import { Card } from "@/app/ui/card"
import { ledgerSocketUrl } from "@/ledger/socket"
import type { WalletSession } from "../portal/session"
import { PortfolioRow } from "./portfolio-cards"
import { loadMultisigXrp, loadObligors, loadPortfolio } from "./portfolio"
import { DashboardTabs } from "./tabs"
import { WalletHeader } from "./wallet-header"

export function DashboardError({ detail }: { detail: string }) {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <Card variant="surface" padding="lg" className="w-full max-w-md text-sm text-red-700">{detail}</Card>
    </main>
  )
}

export async function DashboardView({ session, viewAddress }: { session: WalletSession; viewAddress?: string }) {
  let portfolio: Awaited<ReturnType<typeof loadPortfolio>> | null = null
  const seller = session.roles.includes("seller")
  const investor = session.roles.includes("investor")
  let organisations: Awaited<ReturnType<typeof loadObligors>> = []
  let portfolioDetail = ""
  const multisigXrpPromise = loadMultisigXrp(session.organisationId)
  try {
    portfolio = await loadPortfolio(session.organisationId)
    if (seller) organisations = await loadObligors()
  } catch (error) {
    portfolioDetail = error instanceof Error ? error.message : "The portfolio could not be loaded."
  }
  const multisigXrp = await multisigXrpPromise

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-10">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight text-neutral-900">{session.organisation || session.username}</h1>
        <WalletHeader />
      </header>
      <ProcessTracker socketUrl={ledgerSocketUrl()}>
        {portfolioDetail ? <p className="text-sm text-red-700">{portfolioDetail}</p> : null}
        {portfolio?.omittedInvoices ? (
          <p className="text-sm text-muted">
            {portfolio.omittedInvoices === 1 ? "One invoice was" : `${portfolio.omittedInvoices} invoices were`} left out
            because the currency has no RLUSD rate.
          </p>
        ) : null}
        {portfolio ? (
          <PortfolioRow
            parts={portfolio}
            multisigXrp={multisigXrp}
            seller={seller}
            organisations={organisations}
          />
        ) : null}
        <DashboardTabs investor={investor} seller={seller} viewAddress={viewAddress} />
      </ProcessTracker>
    </main>
  )
}
