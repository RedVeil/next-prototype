"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import type { ActionState } from "@/app/sandbox/actions"
import { createSellerInvoice } from "./dashboard-actions"
import { saveAuctionDuration } from "./auction-actions"

const inputClass =
  "mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400"

export function AddInvoiceButton({
  organisations,
  label = "Add invoice",
  fullWidth = false,
}: {
  organisations: { id: string; legalName: string }[]
  label?: string
  fullWidth?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex h-10 items-center justify-center rounded-md bg-neutral-900 px-4 text-sm font-medium text-white ${fullWidth ? "w-full" : ""}`}
      >
        {label}
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-10" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-invoice-title"
            className="w-full max-w-lg rounded-lg border border-border bg-white p-5 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="add-invoice-title" className="text-lg font-semibold tracking-tight">
                  Add invoice
                </h2>
                <p className="mt-1 text-sm text-neutral-500">Store an invoice issued by this organisation.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-neutral-500" aria-label="Close">
                Close
              </button>
            </div>
            <InvoiceForm
              organisations={organisations}
              onSaved={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </>
  )
}

function InvoiceForm({
  organisations,
  onSaved,
}: {
  organisations: { id: string; legalName: string }[]
  onSaved: () => void
}) {
  const [state, action, pending] = useActionState(createSellerInvoice, null)
  const router = useRouter()
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  useEffect(() => {
    if (!state?.message) return
    onSavedRef.current()
    router.refresh()
  }, [router, state])

  return (
    <form action={action} className="mt-4 grid gap-3">
      <label className="block text-sm text-neutral-600">
        Document id
        <input name="document_id" required className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Obligor
        <select name="obligor_organisation_id" className={inputClass} defaultValue="">
          <option value="">Add a new obligor</option>
          {organisations.map((organisation) => (
            <option key={organisation.id} value={organisation.id}>
              {organisation.legalName}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-neutral-600">
        New obligor name
        <input name="obligor_name" className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        New obligor company id
        <input name="obligor_company_id" className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Face value
        <input name="face_value" type="number" min="0" step="0.01" required className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Currency
        <input name="currency" required defaultValue="BRL" className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Origination date
        <input name="origination_date" type="date" required className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Due date
        <input name="due_date" type="date" required className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Product
        <input name="product" required className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Amount
        <input name="line_amount" type="number" min="0" step="0.01" required className={inputClass} />
      </label>
      <label className="block text-sm text-neutral-600">
        Unit
        <input name="unit" required placeholder="tons, units, hours" className={inputClass} />
      </label>
      <FormFeedback state={state} />
      <button type="submit" disabled={pending} className="h-10 rounded-md bg-neutral-900 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Saving" : "Save invoice"}
      </button>
    </form>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"
      />
    </svg>
  )
}

export function AuctionHoursButton({ hours, onSaved }: { hours: number; onSaved?: (hours: number) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label="Change how long investors can bid"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
      >
        <GearIcon />
      </button>
      {open ? (
        <div className="absolute top-9 right-0 z-10 w-52 rounded-lg border border-border bg-white p-3 shadow-lg">
          <AuctionDurationForm
            key={hours}
            compact
            hours={hours}
            onSaved={(next) => {
              setOpen(false)
              onSaved?.(next)
            }}
          />
        </div>
      ) : null}
    </div>
  )
}

export function AuctionDurationForm({
  hours,
  onSaved,
  compact = false,
}: {
  hours: number
  onSaved?: (hours: number) => void
  compact?: boolean
}) {
  const [state, action, pending] = useActionState(saveAuctionDuration, null)
  const router = useRouter()
  const reported = useRef<typeof state>(null)
  const submitted = useRef(hours)
  useEffect(() => {
    if (!state || !("message" in state) || !state.message || reported.current === state) return
    reported.current = state
    router.refresh()
    onSaved?.(submitted.current)
  }, [onSaved, router, state])
  return (
    <form
      action={action}
      onSubmit={(event) => {
        const next = Number(new FormData(event.currentTarget).get("hours"))
        if (Number.isInteger(next)) submitted.current = next
      }}
      className={compact ? "grid gap-2" : "flex items-end gap-2"}
    >
      <label className="text-sm text-neutral-600">
        {compact ? "Hours" : "Auction hours"}
        <input
          name="hours"
          type="number"
          min={24}
          max={48}
          step={1}
          required
          defaultValue={hours}
          aria-label="Auction hours"
          className={`mt-1 block rounded-md border border-border bg-white px-3 text-sm text-neutral-900 ${compact ? "h-9 w-full" : "h-10 w-24"}`}
        />
      </label>
      <button type="submit" disabled={pending} className="h-9 rounded-md border border-border px-3 text-sm font-medium disabled:opacity-60">
        {pending ? "Saving" : "Save"}
      </button>
      {state && "error" in state && state.error ? <p className="text-xs text-red-700">{state.error}</p> : null}
    </form>
  )
}

function FormFeedback({ state }: { state: ActionState }) {
  if (!state?.error && !state?.message) return null
  return <p className={`text-sm ${state.error ? "text-red-700" : "text-neutral-600"}`}>{state.error ?? state.message}</p>
}
