import { loadUsdRate } from "@/app/match/rate"
import { selectAll, selectIn } from "@/lib/supabase/batch"
import { createServiceClient } from "@/lib/supabase/service"
import { companyBookStats, type CompanyBooksData, type CompanyStatsInput } from "./company-stats"

const INVOICE_COLUMNS =
  "id, seller_organisation_id, obligor_organisation_id, buyer_organisation_id, face_value, currency, risk_score, origination_date, due_date, created_at, sold_price, sold_date, repaid, repaid_date, repayment_amount, buyer_bucket_id"

export async function loadCompanyBooks(organisationId: string, suppliedRate?: number | null): Promise<CompanyBooksData> {
  const supabase = createServiceClient()
  const usdRate = suppliedRate === undefined ? await loadUsdRate() : suppliedRate
  const invoicesWhere = (column: string) =>
    selectAll((from, to) =>
      supabase.from("organisation_invoices").select(INVOICE_COLUMNS).eq(column, organisationId).order("id").range(from, to),
    )
  const [organisation, industryLinks, currencies, sold, owed, bought] = await Promise.all([
    supabase
      .from("organisations")
      .select("legal_name, company_id, country, description, risk_score")
      .eq("id", organisationId)
      .maybeSingle(),
    supabase.from("organisation_industries").select("industry_id").eq("organisation_id", organisationId),
    supabase.from("organisation_currencies").select("currency").eq("organisation_id", organisationId).eq("use", "invoices"),
    invoicesWhere("seller_organisation_id"),
    invoicesWhere("obligor_organisation_id"),
    invoicesWhere("buyer_organisation_id"),
  ])
  const failed = [organisation, industryLinks, currencies].find((result) => result.error)
  if (failed?.error) throw new Error(failed.error.message)
  if (!organisation.data) throw new Error("That company could not be found.")

  const invoiceRows = uniqueInvoices([...sold, ...owed, ...bought])
  const invoiceIds = invoiceRows.map((row) => String(row.id))
  const industryIds = uniqueText((industryLinks.data ?? []).map((row) => row.industry_id))
  const bucketIds = [...new Set(invoiceRows.map((row) => row.buyer_bucket_id).filter((id): id is string => typeof id === "string" && id.length > 0))]
  const partyIds = [
    ...new Set(
      invoiceRows.flatMap((row) => [
        String(row.seller_organisation_id),
        String(row.obligor_organisation_id),
        typeof row.buyer_organisation_id === "string" ? row.buyer_organisation_id : "",
      ]).filter(Boolean),
    ),
  ]
  const [lines, rounds, invitations, offers, buckets, parties, industryNames] = await Promise.all([
    selectIn(invoiceIds, (chunk, from, to) =>
      supabase.from("organisation_invoice_lines").select("invoice_id, product, unit, amount").in("invoice_id", chunk).order("id").range(from, to),
    ),
    selectIn(invoiceIds, (chunk, from, to) =>
      supabase.from("auction_rounds").select("id, invoice_id, status, created_at, updated_at").in("invoice_id", chunk).order("id").range(from, to),
    ),
    selectIn(invoiceIds, (chunk, from, to) =>
      supabase.from("auction_invitations").select("round_id, state").in("invoice_id", chunk).order("id").range(from, to),
    ),
    selectIn(invoiceIds, (chunk, from, to) =>
      supabase.from("invoice_offers").select("round_id, apr").in("invoice_id", chunk).order("id").range(from, to),
    ),
    selectIn(bucketIds, (chunk, from, to) => supabase.from("organisation_buckets").select("id, apr").in("id", chunk).order("id").range(from, to)),
    selectIn(partyIds, (chunk, from, to) =>
      supabase.from("organisations").select("id, legal_name").in("id", chunk).order("id").range(from, to),
    ),
    selectIn(industryIds, (chunk, from, to) => supabase.from("industries").select("name").in("id", chunk).order("id").range(from, to)),
  ])

  const input: CompanyStatsInput = {
    organisationId,
    invoices: invoiceRows.map((row) => ({
      id: String(row.id),
      sellerId: String(row.seller_organisation_id),
      obligorId: String(row.obligor_organisation_id),
      buyerOrganisationId: typeof row.buyer_organisation_id === "string" ? row.buyer_organisation_id : null,
      faceValue: num(row.face_value),
      currency: String(row.currency ?? ""),
      riskScore: num(row.risk_score),
      originationDate: dateOnly(row.origination_date),
      dueDate: dateOnly(row.due_date),
      createdAt: dateOnly(row.created_at),
      soldPrice: optionalNum(row.sold_price),
      soldDate: dateOnly(row.sold_date) || null,
      repaid: Boolean(row.repaid),
      repaidDate: dateOnly(row.repaid_date) || null,
      repaymentAmount: num(row.repayment_amount),
      buyerBucketId: typeof row.buyer_bucket_id === "string" ? row.buyer_bucket_id : null,
    })),
    rounds: rounds.map((row) => ({
      id: String(row.id),
      invoiceId: String(row.invoice_id),
      status: String(row.status ?? ""),
      createdAt: dateOnly(row.created_at),
      updatedAt: dateOnly(row.updated_at),
    })),
    invitations: invitations.map((row) => ({
      roundId: String(row.round_id),
      state: String(row.state ?? ""),
    })),
    offers: offers.map((row) => ({
      roundId: String(row.round_id),
      apr: num(row.apr),
    })),
    lines: lines.map((row) => ({
      invoiceId: String(row.invoice_id),
      product: String(row.product ?? ""),
      unit: String(row.unit ?? ""),
      amount: num(row.amount),
    })),
    bucketAprs: buckets.map((row) => ({ id: String(row.id), apr: num(row.apr) })),
    names: parties.map((row) => ({ id: String(row.id), name: String(row.legal_name ?? "") })),
    today: new Date().toISOString().slice(0, 10),
    usdRate,
  }
  const stats = companyBookStats(input)
  return {
    legalName: String(organisation.data.legal_name ?? ""),
    companyId: String(organisation.data.company_id ?? ""),
    country: String(organisation.data.country ?? ""),
    description: String(organisation.data.description ?? ""),
    industries: uniqueText(industryNames.map((row) => row.name)).sort((left, right) => left.localeCompare(right)),
    invoiceCurrencies: uniqueText((currencies.data ?? []).map((row) => String(row.currency ?? "").toUpperCase())).sort((left, right) =>
      left.localeCompare(right),
    ),
    riskScore: num(organisation.data.risk_score),
    seller: stats.seller,
    buyer: stats.buyer,
    obligor: stats.obligor,
    source: input,
  }
}

function uniqueText(values: unknown[]) {
  return [...new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean))]
}

function uniqueInvoices<T extends { id: unknown }>(rows: T[]) {
  const seen = new Set<string>()
  const unique: T[] = []
  for (const row of rows) {
    const id = String(row.id)
    if (seen.has(id)) continue
    seen.add(id)
    unique.push(row)
  }
  return unique
}

function num(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function optionalNum(value: unknown) {
  if (value === null || value === undefined || value === "") return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function dateOnly(value: unknown) {
  return String(value ?? "").slice(0, 10)
}
