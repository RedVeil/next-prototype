import { selectAll } from "@/lib/supabase/batch"
import { createServiceClient } from "@/lib/supabase/service"
import { loadUsdRate } from "../match/rate"
import { previewMandate, previewRequest, type MandatePreview, type PreviewInvoice, type PreviewLine } from "./mandate-preview"

function asNumber(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function dateOnly(value: unknown) {
  return String(value ?? "").slice(0, 10)
}

export async function loadMandatePreview(organisationId: string, formData: FormData): Promise<{ error: string } | { preview: MandatePreview }> {
  const request = previewRequest(formData)
  if ("error" in request) return request

  const supabase = createServiceClient()
  const [invoices, organisations, links, industries, buckets, lines, snapshot, rate] = await Promise.all([
    selectAll((from, to) =>
      supabase
        .from("organisation_invoices")
        .select(
          "id, seller_organisation_id, obligor_organisation_id, face_value, currency, risk_score, due_date, repaid, sold_price, sold_date, buyer_bucket_id",
        )
        .not("sold_date", "is", null)
        .order("id")
        .range(from, to),
    ),
    selectAll((from, to) => supabase.from("organisations").select("id, legal_name, country").order("id").range(from, to)),
    selectAll((from, to) =>
      supabase
        .from("organisation_industries")
        .select("organisation_id, industry_id")
        .order("organisation_id")
        .order("industry_id")
        .range(from, to),
    ),
    selectAll((from, to) => supabase.from("industries").select("id, name").order("id").range(from, to)),
    selectAll((from, to) => supabase.from("organisation_buckets").select("id, apr").order("id").range(from, to)),
    selectAll((from, to) =>
      supabase.from("organisation_invoice_lines").select("invoice_id, product, amount, unit").order("id").range(from, to),
    ),
    supabase
      .from("organisation_portfolio_snapshots")
      .select("portfolio_rlusd")
      .eq("organisation_id", organisationId)
      .order("captured_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    loadUsdRate(),
  ])

  if (snapshot.error) return { error: snapshot.error.message }

  const names = new Map(organisations.map((row) => [row.id as string, String(row.legal_name ?? "")]))
  const countries = new Map(organisations.map((row) => [row.id as string, String(row.country ?? "")]))
  const industryName = new Map(industries.map((row) => [row.id as string, String(row.name ?? "")]))
  const industriesByOrg = new Map<string, string[]>()
  for (const link of links) {
    const name = industryName.get(link.industry_id as string)
    if (!name) continue
    const list = industriesByOrg.get(link.organisation_id as string) ?? []
    list.push(name)
    industriesByOrg.set(link.organisation_id as string, list)
  }

  const previewInvoices: PreviewInvoice[] = invoices.map((row) => {
    const sellerId = String(row.seller_organisation_id ?? "")
    const soldPrice = row.sold_price === null || row.sold_price === undefined ? null : asNumber(row.sold_price)
    return {
      id: String(row.id),
      sellerId,
      sellerName: names.get(sellerId) ?? "",
      obligorId: String(row.obligor_organisation_id ?? ""),
      obligorName: names.get(String(row.obligor_organisation_id ?? "")) ?? "",
      sellerIndustries: industriesByOrg.get(sellerId) ?? [],
      sellerCountry: countries.get(sellerId) ?? "",
      faceValue: asNumber(row.face_value),
      currency: String(row.currency ?? ""),
      riskScore: asNumber(row.risk_score),
      dueDate: dateOnly(row.due_date),
      repaid: Boolean(row.repaid),
      soldPrice,
      soldDate: dateOnly(row.sold_date),
      buyerBucketId: typeof row.buyer_bucket_id === "string" ? row.buyer_bucket_id : null,
    }
  })

  const previewLines: PreviewLine[] = lines.map((row) => ({
    invoiceId: String(row.invoice_id),
    product: String(row.product ?? ""),
    unit: String(row.unit ?? ""),
    amount: asNumber(row.amount),
  }))

  const bucketApr = new Map<string, number>()
  for (const row of buckets) {
    const apr = Number(row.apr)
    if (Number.isFinite(apr)) bucketApr.set(String(row.id), apr)
  }

  const portfolio = snapshot.data ? asNumber(snapshot.data.portfolio_rlusd) : null

  return {
    preview: previewMandate({
      terms: request.terms,
      invoices: previewInvoices,
      lines: previewLines,
      bucketApr,
      rate,
      portfolio,
      today: new Date().toISOString().slice(0, 10),
      window: request.window,
      paused: request.paused,
    }),
  }
}
