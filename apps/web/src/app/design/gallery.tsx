"use client"

import dynamic from "next/dynamic"
import { useState, type ReactNode } from "react"
import { Badge } from "@/app/ui/badge"
import { Button } from "@/app/ui/button"
import { Card } from "@/app/ui/card"
import { Dialog } from "@/app/ui/dialog"
import { Fact } from "@/app/ui/fact"
import { Field } from "@/app/ui/field"
import { FormGroup } from "@/app/ui/form-group"
import { MultiSelect } from "@/app/ui/multi-select"
import { Select } from "@/app/ui/select"
import { Stat } from "@/app/ui/stat"
import { InvoiceFacts, InvoiceRecordTable, BidFacts, type InvoiceRecord } from "../portal/invoice-record"
import { AuctionHoursButton } from "../portal/seller-controls"
import { OutcomeShare, VolumeBars } from "../portal/mandate-preview-charts"
import { MoneyGroup } from "../portal/money-value"

const ChartTypes = dynamic(() => import("../portal/seller-charts").then((module) => module.ChartTypes), {
  ssr: false,
  loading: () => <p className="text-sm text-neutral-600">Loading charts.</p>,
})

const buttonSizes = ["xs", "sm", "narrow", "md", "lg"] as const

const sampleRows: InvoiceRecord[] = [
  {
    id: "sold",
    documentId: "NF-2026-00010428",
    customer: "Northwind Trading",
    goods: "Soybeans",
    issued: "2026-01-15",
    dueDate: "2026-04-15",
    repaid: false,
    repaidOn: null,
    faceValue: 125000,
    currency: "BRL",
    price: 118000,
    tenorFrom: "2026-02-01",
    saleRate: 5.4,
    status: <Badge tone="positive">Sold</Badge>,
    buckets: ["Harvest mandate"],
  },
  {
    id: "open",
    documentId: "NF-2026-00010811",
    customer: "Contoso",
    goods: "Freight",
    issued: "2026-03-02",
    dueDate: "2026-06-02",
    repaid: false,
    repaidOn: null,
    faceValue: 48000,
    currency: "USD",
    price: null,
    tenorFrom: null,
    saleRate: null,
    status: <Badge tone="neutral">Unsold</Badge>,
  },
]

type ModalKind = "mandate" | "invoice" | "company" | "quotes" | "auction" | "bid"

export function DesignGallery() {
  const [modal, setModal] = useState<ModalKind | null>(null)
  const [auctionHours, setAuctionHours] = useState(24)
  const [bidAmount, setBidAmount] = useState("22000.00")
  const [showPreview, setShowPreview] = useState(false)
  const [previewWindow, setPreviewWindow] = useState<"90" | "365" | "all">("all")
  return (
    <main className="mx-auto w-full max-w-6xl px-6 py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Design</h1>
      <p className="mt-2 text-sm text-neutral-500">Style guide. Product screens are built from these components.</p>

      <Section title="Button and Select">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="quiet">Quiet</Button>
          {buttonSizes.map((size) => (
            <Button key={size} size={size} variant="secondary">
              {size}
            </Button>
          ))}
          <Select defaultValue="open" className="w-40">
            <option value="open">Open</option>
            <option value="history">History</option>
          </Select>
        </div>
      </Section>

      <Section title="MultiSelect">
        <MultiSelect
          label="Region"
          options={[
            { value: "br", label: "Brazil" },
            { value: "us", label: "United States" },
            { value: "de", label: "Germany" },
          ]}
          selected={["br", "us"]}
          className="relative w-56"
        />
      </Section>

      <Section title="Badge">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone="positive">Active</Badge>
          <Badge tone="warning">Pending</Badge>
          <Badge tone="danger">Declined</Badge>
          <Badge tone="neutral">No bid</Badge>
          <Badge tone="positive">Sold</Badge>
          <Badge tone="warning">In Auction</Badge>
          <Badge tone="neutral">Unsold</Badge>
        </div>
      </Section>

      <Section title="Card">
        <div className="grid gap-4 sm:grid-cols-2">
          <Card variant="surface" padding="lg" as="section">
            <p className="text-sm text-muted">Portfolio</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight">1,250.00 RLUSD</p>
          </Card>
          <Card padding="sm">
            <p className="text-lg font-semibold tracking-tight text-neutral-900">Auction</p>
            <p className="mt-1 text-sm text-neutral-500">White panel</p>
          </Card>
        </div>
      </Section>

      <Section title="Fact">
        <dl className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
          <Fact numeric ink label="APR" value="12.0%" />
          <Fact size="sm" numeric label="Sold face value" value="1,250.00 USD" />
          <Fact tip="The obligor of the invoice" label="Customer" value="Northwind" />
        </dl>
      </Section>

      <Section title="Stat">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Stat label="Volume" value="48,200.00 USD" hint="Sum of sold prices" tone="neutral" as="div" padding="tile" />
          <Stat label="Profit / loss" value="+1,240.00 USD" hint="Realized on repaid invoices" tone="positive" as="div" padding="tile" />
          <Stat label="Eligible" value="12" size="lg" padding="sm" as="div" />
        </div>
      </Section>

      <Section title="Field">
        <div className="max-w-sm">
          <Field label="Document id">
            <input defaultValue="INV-1042" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-neutral-900" />
          </Field>
        </div>
      </Section>

      <Section title="Modals">
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setModal("mandate")}>Mandate</Button>
          <Button variant="secondary" onClick={() => setModal("invoice")}>Add invoice</Button>
          <Button variant="secondary" onClick={() => setModal("company")}>Company stats</Button>
          <Button variant="secondary" onClick={() => setModal("quotes")}>Request quotes</Button>
          <Button variant="secondary" onClick={() => setModal("auction")}>Interact</Button>
          <Button variant="secondary" onClick={() => setModal("bid")}>Investor bid</Button>
        </div>
        {modal === "mandate" ? (
          <Dialog
            wide
            title="Create mandate"
            description="These terms decide which invoices are offered to this mandate."
            onClose={() => setModal(null)}
          >
            <div className="grid gap-3">
              <FormGroup title="Mandate">
                <Field weight="medium" label="Name">
                  <input defaultValue="Harvest" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Status">
                  <Select defaultValue="active" className="mt-1.5 w-full">
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                  </Select>
                </Field>
              </FormGroup>
              <FormGroup title="Who it matches">
                <Field weight="medium" label="Risk from">
                  <input defaultValue="0" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Risk to">
                  <input defaultValue="10000" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Industries" wide>
                  <input defaultValue="Agriculture" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Countries">
                  <input defaultValue="BR" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Currencies">
                  <input defaultValue="BRL, USD" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
              </FormGroup>
              <FormGroup title="Invoice size and tenor">
                <Field weight="medium" label="Face value minimum">
                  <input defaultValue="0" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Face value maximum">
                  <input defaultValue="1000000" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Tenor minimum days">
                  <input defaultValue="30" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="Tenor maximum days">
                  <input defaultValue="180" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
              </FormGroup>
              <FormGroup title="Capital controls">
                <Field weight="medium" label="Limit">
                  <Select defaultValue="flat_usd" className="mt-1.5 w-full">
                    <option value="flat_usd">Flat USD</option>
                    <option value="portfolio_percent">Percent of portfolio</option>
                  </Select>
                </Field>
                <Field weight="medium" label="USD limit">
                  <input defaultValue="1000000" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field weight="medium" label="APR (%)" wide>
                  <input defaultValue="10" className="mt-1.5 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
              </FormGroup>
            </div>
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button>Save mandate</Button>
                <Button variant="quiet" onClick={() => setShowPreview(true)}>
                  Preview
                </Button>
                <div className="box-border inline-flex h-10 items-stretch rounded-md border border-border p-0.5" role="radiogroup" aria-label="Preview window">
                  {(
                    [
                      ["90", "90 days"],
                      ["365", "365 days"],
                      ["all", "All"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={previewWindow === id}
                      onClick={() => setPreviewWindow(id)}
                      className={`inline-flex items-center rounded px-2.5 text-sm ${previewWindow === id ? "bg-neutral-900 text-white" : "text-neutral-600"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {showPreview ? (
                <section className="border-t border-border pt-5">
                  <h3 className="text-base font-semibold tracking-tight text-neutral-950">Historical preview</h3>
                  <p className="mt-1 text-sm text-neutral-500">
                    Sold invoices this mandate would have won on price, at 10.0%.
                  </p>
                  <div className="mt-4">
                    <VolumeBars
                      sold={{ count: 40, faceUsd: 2_400_000 }}
                      bought={{ count: 12, faceUsd: 860_000 }}
                      limitUsd={1_000_000}
                      limitPercent={null}
                    />
                    <p className="mt-3 text-sm text-neutral-500">12 of 12 would have fit, in sold-date order.</p>
                  </div>
                  <div className="mt-6">
                    <OutcomeShare
                      repaid={{ count: 8, faceUsd: 540_000, missingUsd: 0 }}
                      overdue={{ count: 1, faceUsd: 40_000, missingUsd: 0 }}
                      current={{ count: 3, faceUsd: 280_000, missingUsd: 0 }}
                    />
                  </div>
                </section>
              ) : null}
            </div>
          </Dialog>
        ) : null}
        {modal === "invoice" ? (
          <Dialog title="Add invoice" size="xl" onClose={() => setModal(null)}>
            <div className="grid gap-3">
              <FormGroup title="Invoice">
                <Field label="Document id" wide>
                  <input defaultValue="NF-2026-00010428" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field label="Face value">
                  <input defaultValue="125000" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field label="Currency">
                  <input defaultValue="BRL" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
              </FormGroup>
              <FormGroup title="Obligor">
                <Field label="Obligor" wide>
                  <Select defaultValue="northwind" className="mt-1 w-full">
                    <option value="northwind">Northwind</option>
                    <option value="contoso">Contoso</option>
                  </Select>
                </Field>
              </FormGroup>
              <FormGroup title="Line">
                <Field label="Product" wide>
                  <input defaultValue="Soybeans" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field label="Amount">
                  <input defaultValue="100" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
                <Field label="Unit">
                  <input defaultValue="tons" className="mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm" />
                </Field>
              </FormGroup>
            </div>
          </Dialog>
        ) : null}
        {modal === "company" ? (
          <Dialog
            label="Company stats"
            size="6xl"
            overlay="screen"
            onClose={() => setModal(null)}
            actions={<span className="text-sm font-medium text-neutral-900 underline">Open in new tab</span>}
          >
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-neutral-900">Northwind Trading</h2>
            <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              <Fact size="sm" numeric label="Region" value="Brazil" />
              <Fact size="sm" numeric label="Risk score" value="72" />
            </dl>
          </Dialog>
        ) : null}
        {modal === "quotes" ? (
          <Dialog title="Request Quotes" onClose={() => setModal(null)}>
            <div className="rounded-lg border border-border bg-neutral-50 p-4">
              <InvoiceFacts row={sampleRows[0]} rate={5.4} today="2026-12-03" stacked showSale={false} />
            </div>
            <div className="mt-4 flex items-start justify-between gap-3">
              <p className="text-sm text-neutral-700">Investors have up to {auctionHours} hours to bid for your invoice.</p>
              <AuctionHoursButton hours={auctionHours} onSaved={setAuctionHours} />
            </div>
            <div className="mt-4">
              <Button>Request</Button>
            </div>
          </Dialog>
        ) : null}
        {modal === "auction" ? (
          <Dialog title="NF-2026-00010428" description="4h 12m 8s · Active" onClose={() => setModal(null)}>
            <div className="rounded-lg border border-border bg-neutral-50 p-4">
              <InvoiceFacts row={sampleRows[0]} rate={5.4} today="2026-12-03" stacked showSale={false} />
              <div className="mt-4 border-t border-border pt-4">
                <BidFacts
                  face={125000}
                  currency="BRL"
                  due="2026-04-15"
                  today="2026-12-03"
                  rlusd={22000}
                  proceeds={118000}
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-start gap-2">
              <Button>Accept</Button>
              <Button variant="secondary">Close Auction</Button>
            </div>
          </Dialog>
        ) : null}
        {modal === "bid" ? (
          <Dialog
            title="NF-2026-00010428"
            description="4h 12m · Bid"
            onClose={() => setModal(null)}
          >
            <div className="rounded-lg border border-border bg-neutral-50 p-4">
              <InvoiceFacts row={sampleRows[0]} rate={5.4} today="2026-12-03" stacked showSale={false} />
              <div className="mt-4 border-t border-border pt-4">
                <BidFacts
                  label="Your bid"
                  face={125000}
                  currency="BRL"
                  due="2026-04-15"
                  today="2026-12-03"
                  rlusd={22000}
                  proceeds={118000}
                  amount={bidAmount}
                  onAmount={setBidAmount}
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button>Bid</Button>
              <Button variant="quiet">Decline</Button>
            </div>
          </Dialog>
        ) : null}
      </Section>

      <Section title="Charts">
        <ChartTypes />
      </Section>

      <Section title="Money">
        <div className="grid gap-6 text-sm sm:grid-cols-2">
          <MoneyGroup rows={[{ amount: 1250, currency: "USD" }]} rate={null} />
          <MoneyGroup rows={[{ amount: 125000, currency: "BRL" }]} rate={5.4} />
        </div>
      </Section>

      <Section title="Invoice">
        <InvoiceRecordTable rows={sampleRows} rate={5.4} today="2026-12-03" showStatus showBuckets />
        <Card padding="md" className="mt-4">
          <InvoiceFacts row={sampleRows[0]} rate={5.4} today="2026-12-03" stacked />
        </Card>
      </Section>
    </main>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold tracking-tight text-neutral-900">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  )
}
