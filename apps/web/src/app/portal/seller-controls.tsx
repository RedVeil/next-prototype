"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import type { ActionState } from "@/app/sandbox/actions"
import { Button } from "@/app/ui/button"
import { Dialog } from "@/app/ui/dialog"
import { Field } from "@/app/ui/field"
import { FormGroup } from "@/app/ui/form-group"
import { Select } from "@/app/ui/select"
import { createSellerInvoice } from "./dashboard-actions"
import { saveAuctionDuration } from "./auction-actions"

const inputClass =
  "mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400"

const NEW_OBLIGOR = "new"

export function AddInvoiceButton({
  organisations,
  label = "Add invoice",
  fullWidth = false,
  variant = "primary",
}: {
  organisations: { id: string; legalName: string }[]
  label?: string
  fullWidth?: boolean
  variant?: "primary" | "secondary"
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant={variant} fullWidth={fullWidth} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open ? (
        <Dialog title="Add invoice" size="xl" bodyClassName="" onClose={() => setOpen(false)}>
          <InvoiceForm organisations={organisations} onSaved={() => setOpen(false)} />
        </Dialog>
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
  const [obligorChoice, setObligorChoice] = useState("")
  const creatingObligor = obligorChoice === NEW_OBLIGOR
  const router = useRouter()
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  useEffect(() => {
    if (!state?.message) return
    onSavedRef.current()
    router.refresh()
  }, [router, state])

  return (
    <form action={action} className="mt-5">
      <input type="hidden" name="obligor_organisation_id" value={creatingObligor ? "" : obligorChoice} />
      <div className="grid gap-3">
        <FormGroup title="Invoice">
          <Field label="Document id" wide>
            <input name="document_id" required className={inputClass} />
          </Field>
          <Field label="Face value">
            <input name="face_value" type="number" min="0" step="0.01" required className={inputClass} />
          </Field>
          <Field label="Currency">
            <input name="currency" required defaultValue="BRL" className={inputClass} />
          </Field>
          <Field label="Origination date">
            <input name="origination_date" type="date" required className={inputClass} />
          </Field>
          <Field label="Due date">
            <input name="due_date" type="date" required className={inputClass} />
          </Field>
        </FormGroup>
        <FormGroup title="Obligor">
          <Field label="Obligor" wide>
            <Select
              required
              value={obligorChoice}
              onChange={(event) => setObligorChoice(event.target.value)}
              className="mt-1 w-full"
            >
              <option value="" disabled>
                Select an obligor
              </option>
              <option value={NEW_OBLIGOR}>New Obligor</option>
              {organisations.map((organisation) => (
                <option key={organisation.id} value={organisation.id}>
                  {organisation.legalName}
                </option>
              ))}
            </Select>
          </Field>
          {creatingObligor ? (
            <>
              <Field label="Name">
                <input name="obligor_name" required className={inputClass} />
              </Field>
              <Field label="Company id">
                <input name="obligor_company_id" required className={inputClass} />
              </Field>
            </>
          ) : null}
        </FormGroup>
        <FormGroup title="Line">
          <Field label="Product" wide>
            <input name="product" required className={inputClass} />
          </Field>
          <Field label="Amount">
            <input name="line_amount" type="number" min="0" step="0.01" required className={inputClass} />
          </Field>
          <Field label="Unit">
            <input name="unit" required placeholder="tons, units, hours" className={inputClass} />
          </Field>
        </FormGroup>
      </div>
      <div className="mt-4 grid gap-3">
        <FormFeedback state={state} />
        <Button type="submit" disabled={pending} fullWidth>
          {pending ? "Saving" : "Save invoice"}
        </Button>
      </div>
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
      <Field label={compact ? "Hours" : "Auction hours"}>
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
      </Field>
      <Button type="submit" variant="quiet" size="sm" disabled={pending}>
        {pending ? "Saving" : "Save"}
      </Button>
      {state && "error" in state && state.error ? <p className="text-xs text-red-700">{state.error}</p> : null}
    </form>
  )
}

function FormFeedback({ state }: { state: ActionState }) {
  if (!state?.error && !state?.message) return null
  return <p className={`text-sm ${state.error ? "text-red-700" : "text-neutral-600"}`}>{state.error ?? state.message}</p>
}
