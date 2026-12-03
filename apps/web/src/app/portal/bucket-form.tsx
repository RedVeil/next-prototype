"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import type { ActionState } from "@/app/sandbox/actions"
import { Button } from "@/app/ui/button"
import { Fact } from "@/app/ui/fact"
import { Field } from "@/app/ui/field"
import { FormGroup } from "@/app/ui/form-group"
import { Select } from "@/app/ui/select"
import { createPortalBucket, previewPortalMandate, updatePortalBucket } from "./dashboard-actions"
import { formatAmount, formatApr } from "./format"
import type { DashboardBucket } from "./investor-data"
import type { CountFace, CurrencySplit, FaceSplit, MandatePreview, PreviewWindow, ProductSplit } from "./mandate-preview"
import type { FeatureChoice } from "./market-query"

const inputClass =
  "mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm font-normal text-neutral-900 outline-none focus:border-neutral-400"

export type BucketFormPreset = {
  name: string
  riskLow: number
  riskHigh: number
  industries: string
  countries: string
  currencies: string
  featureChoices: FeatureChoice[]
  // Null or omitted keeps the form default. Market fills these from the eligible slice.
  faceMin?: number | null
  faceMax?: number | null
  tenorMin?: number | null
  tenorMax?: number | null
  apr?: number | null
}

export function BucketForm({
  bucket,
  features,
  preset,
  onSaved,
}: {
  bucket: DashboardBucket | null
  features: { id: string; name: string }[]
  preset?: BucketFormPreset
  onSaved: () => void
}) {
  const [state, action, pending] = useActionState(bucket ? updatePortalBucket : createPortalBucket, null)
  useSaved(state, onSaved)
  const creating = bucket === null
  const [aprPercent, setAprPercent] = useState(percentText(creating ? finiteOr(preset?.apr, 0.1) : bucket.apr))
  const [exposureKind, setExposureKind] = useState(bucket?.exposureKind === "portfolio_percent" ? "portfolio_percent" : "flat_usd")
  const [usdLimit, setUsdLimit] = useState(numberText(bucket?.exposureLimitUsd, creating ? "1000000" : ""))
  const [percentLimit, setPercentLimit] = useState(numberText(bucket?.exposureLimitPercent, ""))
  const featureChoices = bucket?.featureChoices ?? preset?.featureChoices ?? []
  const featureModes = new Map(featureChoices.map((choice) => [choice.id, choice.mode]))
  const flat = exposureKind === "flat_usd"
  const formRef = useRef<HTMLFormElement>(null)
  const asked = useRef(false)
  const [previewWindow, setPreviewWindow] = useState<PreviewWindow>("all")
  const [preview, setPreview] = useState<MandatePreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)

  async function runPreview(form: HTMLFormElement, span: PreviewWindow) {
    setPreviewing(true)
    const data = new FormData(form)
    data.set("preview_window", span)
    const result = await previewPortalMandate(data)
    setPreviewing(false)
    if ("error" in result) {
      setPreviewError(result.error)
      setPreview(null)
      return
    }
    setPreviewError(null)
    setPreview(result.preview)
  }

  function chooseWindow(span: PreviewWindow) {
    setPreviewWindow(span)
    if (asked.current && formRef.current) void runPreview(formRef.current, span)
  }

  return (
    <form ref={formRef} action={action}>
      {bucket ? <input type="hidden" name="id" value={bucket.id} /> : null}
      <input type="hidden" name="apr" value={fractionText(aprPercent)} />
      <div className="grid gap-3">
      <FormGroup title="Mandate">
          <Field weight="medium" label="Name">
            <input name="name" required defaultValue={bucket?.name ?? preset?.name ?? ""} className={inputClass} />
          </Field>
          <Field weight="medium" label="Status">
            <Select name="status" defaultValue={bucket?.status ?? "active"} className="mt-1.5 w-full">
              <option value="active">Active</option>
              <option value="paused">Paused</option>
            </Select>
          </Field>
      </FormGroup>
      <FormGroup title="Who it matches">
          <Field weight="medium" label="Risk from">
            <input
              name="risk_low"
              type="number"
              min="0"
              max="10000"
              step="1"
              required
              defaultValue={bucket?.riskLow ?? preset?.riskLow ?? 0}
              className={inputClass}
            />
          </Field>
          <Field weight="medium" label="Risk to">
            <input
              name="risk_high"
              type="number"
              min="0"
              max="10000"
              step="1"
              required
              defaultValue={bucket?.riskHigh ?? preset?.riskHigh ?? 10000}
              className={inputClass}
            />
          </Field>
          <Field weight="medium" label="Industries" wide>
            <input
              name="industries"
              placeholder="Agriculture, Metals"
              defaultValue={bucket ? bucket.industries.join(", ") : (preset?.industries ?? "")}
              className={inputClass}
            />
          </Field>
          <Field weight="medium" label="Countries">
            <input
              name="countries"
              placeholder="BR, US"
              defaultValue={bucket ? bucket.countries.join(", ") : (preset?.countries ?? "")}
              className={inputClass}
            />
          </Field>
          <Field weight="medium" label="Currencies">
            <input
              name="currencies"
              placeholder="BRL, USD"
              defaultValue={bucket ? bucket.currencies.join(", ") : (preset?.currencies ?? "")}
              className={inputClass}
            />
          </Field>
      </FormGroup>
      <FormGroup title="Invoice size and tenor">
          <Field weight="medium" label="Face value minimum">
            <input
              name="face_min"
              type="number"
              min="0"
              step="0.01"
              required
              defaultValue={creating ? finiteOr(preset?.faceMin, 0) : bucket.faceMin}
              className={inputClass}
            />
          </Field>
          <Field weight="medium" label="Face value maximum">
            <input
              name="face_max"
              type="number"
              min="0"
              step="0.01"
              required
              defaultValue={creating ? finiteOr(preset?.faceMax, 1000000) : bucket.faceMax}
              className={inputClass}
            />
          </Field>
          <Field weight="medium" label="Tenor minimum days">
            <input name="tenor_min" type="number" min="0" step="1" defaultValue={dayText(creating ? preset?.tenorMin : bucket.tenorMin)} className={inputClass} />
          </Field>
          <Field weight="medium" label="Tenor maximum days">
            <input name="tenor_max" type="number" min="0" step="1" defaultValue={dayText(creating ? preset?.tenorMax : bucket.tenorMax)} className={inputClass} />
          </Field>
      </FormGroup>
      <FormGroup title="Features" columns={false}>
        {features.length === 0 ? <p className="text-xs text-neutral-400 sm:col-span-2">No features are set up.</p> : null}
          {features.map((feature) => {
            const mode = featureModes.get(feature.id) ?? "any"
            return (
              <div key={feature.id} className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-medium text-neutral-600">{feature.name}</p>
                <div className="inline-flex rounded-md border border-border p-0.5" role="radiogroup" aria-label={feature.name}>
                  {(["any", "yes", "no"] as const).map((value) => (
                    <label
                      key={value}
                      className="cursor-pointer rounded px-2.5 py-1 text-sm text-neutral-600 has-[:checked]:bg-neutral-900 has-[:checked]:text-white"
                    >
                      <input
                        type="radio"
                        name={`feature_mode_${feature.id}`}
                        value={value}
                        defaultChecked={mode === value}
                        className="sr-only"
                      />
                      {value === "any" ? "Any" : value === "yes" ? "Has" : "Has not"}
                    </label>
                  ))}
                </div>
              </div>
            )
          })}
      </FormGroup>
      <FormGroup title="Capital controls">
          <Field weight="medium" label="Limit">
            <Select
              name="exposure_kind"
              value={exposureKind}
              onChange={(event) => setExposureKind(event.target.value)}
              className="mt-1.5 w-full"
            >
              <option value="flat_usd">Flat USD</option>
              <option value="portfolio_percent">Percent of portfolio</option>
            </Select>
          </Field>
          {flat ? (
            <Field weight="medium" label="USD limit">
              <input
                name="exposure_limit_usd"
                type="number"
                min="0"
                step="0.01"
                required
                value={usdLimit}
                onChange={(event) => setUsdLimit(event.target.value)}
                className={inputClass}
              />
            </Field>
          ) : (
            <Field weight="medium" label="Percent of portfolio">
              <input
                name="exposure_limit_percent"
                type="number"
                min="0"
                step="0.01"
                required
                value={percentLimit}
                onChange={(event) => setPercentLimit(event.target.value)}
                className={inputClass}
              />
            </Field>
          )}
          <Field weight="medium" label="APR (%)" wide>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={aprPercent}
              onChange={(event) => setAprPercent(event.target.value)}
              className={inputClass}
            />
          </Field>
        {flat ? <input type="hidden" name="exposure_limit_percent" value={percentLimit} /> : <input type="hidden" name="exposure_limit_usd" value={usdLimit} />}
      </FormGroup>
      </div>
      <div className="mt-4 space-y-3">
        <Feedback state={state} />
        {previewError ? <p className="text-sm text-red-700">{previewError}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving" : "Save mandate"}
          </Button>
          <Button
            type="button"
            variant="quiet"
            disabled={previewing}
            onClick={() => {
              if (!formRef.current) return
              asked.current = true
              void runPreview(formRef.current, previewWindow)
            }}
          >
            {previewing ? "Previewing" : "Preview"}
          </Button>
          <WindowSwitch value={previewWindow} disabled={previewing} onChange={chooseWindow} />
        </div>
        {preview ? <PreviewPanel preview={preview} /> : null}
      </div>
    </form>
  )
}

function WindowSwitch({
  value,
  disabled,
  onChange,
}: {
  value: PreviewWindow
  disabled: boolean
  onChange: (span: PreviewWindow) => void
}) {
  const options: { id: PreviewWindow; label: string }[] = [
    { id: "90", label: "90 days" },
    { id: "365", label: "365 days" },
    { id: "all", label: "All" },
  ]
  return (
    <div className="inline-flex rounded-md border border-border p-0.5" role="radiogroup" aria-label="Preview window">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={disabled}
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded px-2.5 py-1 text-sm disabled:opacity-60 ${value === option.id ? "bg-neutral-900 text-white" : "text-neutral-600"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function PreviewPanel({ preview }: { preview: MandatePreview }) {
  const limit =
    preview.limitUsd === null
      ? "The limit could not be priced."
      : `${formatAmount(preview.bought.faceUsd)} USD against a limit of ${formatAmount(preview.limitUsd)} USD${
          preview.limitPercent === null ? "" : ` (${formatAmount(preview.limitPercent)}% of today's portfolio)`
        }.`
  const fit = preview.fitCount === null ? "" : ` ${preview.fitCount} of ${preview.bought.count} would have fit, in sold-date order.`
  return (
    <section className="border-t border-border pt-5">
      <h3 className="text-base font-semibold tracking-tight text-neutral-950">Historical preview</h3>
      <p className="mt-1 text-sm text-neutral-500">
        Sold invoices this mandate would have won on price, at {formatApr(preview.apr)}. Features are not used for an invite.
        {preview.paused ? " A paused mandate is not invited. This count uses the terms as if it were active." : ""}
      </p>
      {preview.limitNote ? <p className="mt-1 text-sm text-neutral-500">{preview.limitNote}</p> : null}
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm">
        <Fact numeric ink label="Could have bought" value={countFace(preview.bought)} />
        <Fact numeric ink
          label="Of sold volume"
          value={`${preview.bought.count} of ${preview.sold.count} · ${formatAmount(preview.bought.faceUsd)} of ${formatAmount(preview.sold.faceUsd)} USD`}
        />
        <Fact numeric ink label="Against the limit" value={`${limit}${fit}`} />
      </dl>
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm">
        <Fact numeric ink label="Repaid" value={countFace(preview.outcomes.repaid)} />
        <Fact numeric ink label="Overdue" value={countFace(preview.outcomes.overdue)} />
        <Fact numeric ink label="Not yet due" value={countFace(preview.outcomes.current)} />
      </dl>
      {preview.bought.missingUsd > 0 ? (
        <p className="mt-3 text-sm text-neutral-500">{preview.bought.missingUsd} bought invoices have no USD face value.</p>
      ) : null}
      {preview.sold.missingUsd > 0 ? (
        <p className="mt-3 text-sm text-neutral-500">{preview.sold.missingUsd} sold invoices have no USD face value.</p>
      ) : null}
      {preview.bought.count === 0 ? <p className="mt-4 text-sm text-neutral-500">No sold invoice would have been bought on these terms.</p> : null}
      {preview.bought.count > 0 ? (
        <div className="mt-4 grid gap-4">
          <SplitList title="Sellers" rows={preview.sellers} />
          <SplitList title="Obligors" rows={preview.obligors} />
          <CurrencyList rows={preview.currencies} />
          <ProductList rows={preview.products} />
        </div>
      ) : null}
    </section>
  )
}

function countFace(count: CountFace) {
  return `${count.count} · ${formatAmount(count.faceUsd)} USD`
}

function SplitList({ title, rows }: { title: string; rows: FaceSplit[] }) {
  return (
    <div>
      <h4 className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{title}</h4>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.id} className="flex justify-between gap-3 tabular-nums">
            <span className="text-neutral-900">{row.name}</span>
            <span className="text-neutral-600">
              {row.count} · {formatAmount(row.faceUsd)} USD
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CurrencyList({ rows }: { rows: CurrencySplit[] }) {
  return (
    <div>
      <h4 className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Currencies</h4>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.currency} className="flex justify-between gap-3 tabular-nums">
            <span className="text-neutral-900">{row.currency}</span>
            <span className="text-neutral-600">
              {row.count} · {formatAmount(row.face)} {row.currency} · {formatAmount(row.faceUsd)} USD
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ProductList({ rows }: { rows: ProductSplit[] }) {
  return (
    <div>
      <h4 className="text-xs font-medium tracking-wide text-neutral-500 uppercase">Products</h4>
      {rows.length === 0 ? <p className="mt-2 text-sm text-neutral-500">No product lines.</p> : null}
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((row) => (
          <li key={`${row.product}::${row.unit}`} className="flex justify-between gap-3 tabular-nums">
            <span className="text-neutral-900">
              {row.product} ({row.unit})
            </span>
            <span className="text-neutral-600">
              {row.invoices} · {formatAmount(row.amount)} {row.unit}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function finiteOr(value: number | null | undefined, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function numberText(value: number | null | undefined, fallback: string) {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : fallback
}

function dayText(value: number | null | undefined) {
  return numberText(value, "")
}

function percentText(apr: number) {
  return String(Math.round(apr * 100 * 10000) / 10000)
}

function fractionText(percent: string) {
  if (!percent.trim()) return ""
  const value = Number(percent)
  if (!Number.isFinite(value)) return ""
  return String(Math.round((value / 100) * 1e8) / 1e8)
}

export function Feedback({ state }: { state: ActionState }) {
  if (!state?.error && !state?.message) return null
  return <p className={`text-sm ${state.error ? "text-red-700" : "text-neutral-600"}`}>{state.error ?? state.message}</p>
}

export function useSaved(state: ActionState, onSaved: () => void) {
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  useEffect(() => {
    if (state?.message) onSavedRef.current()
  }, [state])
}
