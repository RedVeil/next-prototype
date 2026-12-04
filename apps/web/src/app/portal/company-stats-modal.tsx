"use client"

import { useEffect, useState, type ReactNode } from "react"
import { Dialog } from "@/app/ui/dialog"
import { loadCompanyBooksPanel } from "../dashboard/panels"
import { companyBookStats, type CompanyBooksData, type CompanyStatsInput } from "./company-stats"
import { CompanyBooksView } from "./company-stats-view"

export function CompanyStatsLink({
  id,
  invoiceIds,
  className = "",
  children,
}: {
  id: string
  invoiceIds?: string[]
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`font-medium text-neutral-900 underline ${className}`}>
        {children}
      </button>
      {open ? <CompanyStatsModal id={id} invoiceIds={invoiceIds} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function CompanyStatsModal({ id, invoiceIds, onClose }: { id: string; invoiceIds?: string[]; onClose: () => void }) {
  const [books, setBooks] = useState<CompanyBooksData | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    let current = true
    loadCompanyBooksPanel(id)
      .then((loaded) => {
        if (current) setBooks(loaded)
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "That company could not be loaded.")
      })
    return () => {
      current = false
    }
  }, [id])

  const href = `/dashboard/company/${encodeURIComponent(id)}`
  return (
    <Dialog
      label="Company stats"
      size="6xl"
      overlay="screen"
      onClose={onClose}
      actions={
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-neutral-900 underline">
          Open in new tab
        </a>
      }
    >
      {invoiceIds ? <p className="mt-4 text-sm text-neutral-600">This book is the current market slice.</p> : null}
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
      {!error && !books ? <p className="mt-4 text-sm text-neutral-500">Loading…</p> : null}
      {books ? <CompanyBooksView books={invoiceIds ? limitBooks(books, invoiceIds) : books} /> : null}
    </Dialog>
  )
}

function limitBooks(books: CompanyBooksData, invoiceIds: string[]): CompanyBooksData {
  const ids = new Set(invoiceIds)
  const invoices = books.source.invoices.filter((invoice) => ids.has(invoice.id))
  const kept = new Set(invoices.map((invoice) => invoice.id))
  const rounds = books.source.rounds.filter((round) => kept.has(round.invoiceId))
  const roundIds = new Set(rounds.map((round) => round.id))
  const source: CompanyStatsInput = {
    ...books.source,
    invoices,
    rounds,
    lines: books.source.lines.filter((line) => kept.has(line.invoiceId)),
    invitations: books.source.invitations.filter((invitation) => roundIds.has(invitation.roundId)),
    offers: books.source.offers.filter((offer) => roundIds.has(offer.roundId)),
  }
  return { ...books, ...companyBookStats(source), source }
}
