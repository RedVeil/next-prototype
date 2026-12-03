"use server"

import { revalidatePath } from "next/cache"
import { createBucket, createInvoice, updateBucket, type ActionState } from "@/app/sandbox/actions"
import { createServiceClient } from "@/lib/supabase/service"
import { loadMandatePreview } from "./mandate-preview-data"
import type { MandatePreview } from "./mandate-preview"
import { actingOrganisation } from "./role-session"

function text(formData: FormData, name: string) {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

async function investorOrganisation() {
  try {
    const acting = await actingOrganisation("investor")
    if (!acting) return { error: "Sign in as an investor." }
    return { organisationId: acting.organisationId }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The database did not respond." }
  }
}

async function sellerOrganisation() {
  try {
    const acting = await actingOrganisation("seller")
    if (!acting) return { error: "Sign in as a seller." }
    return { organisationId: acting.organisationId }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The database did not respond." }
  }
}

function refreshPortals() {
  revalidatePath("/dashboard")
}

async function ownBucket(organisationId: string, id: string) {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from("organisation_buckets")
    .select("id")
    .eq("id", id)
    .eq("organisation_id", organisationId)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!data) return { error: "That mandate was not found." }
  return { id }
}

export async function createPortalBucket(_state: ActionState, formData: FormData): Promise<ActionState> {
  const investor = await investorOrganisation()
  if ("error" in investor) return investor
  formData.set("organisation_id", investor.organisationId)
  return createBucket(null, formData)
}

export async function updatePortalBucket(_state: ActionState, formData: FormData): Promise<ActionState> {
  const investor = await investorOrganisation()
  if ("error" in investor) return investor
  const id = text(formData, "id")
  if (!id) return { error: "Choose a mandate to edit." }
  const owned = await ownBucket(investor.organisationId, id)
  if ("error" in owned) return owned
  formData.set("organisation_id", investor.organisationId)
  return updateBucket(null, formData)
}

export async function setPortalBucketStatus(id: string, status: "active" | "paused"): Promise<ActionState> {
  const investor = await investorOrganisation()
  if ("error" in investor) return investor
  const owned = await ownBucket(investor.organisationId, id)
  if ("error" in owned) return owned
  const supabase = createServiceClient()
  const { error } = await supabase.from("organisation_buckets").update({ status }).eq("id", id)
  if (error) return { error: error.message }
  return { message: status === "paused" ? "Mandate paused." : "Mandate active." }
}

export async function deletePortalBucket(id: string): Promise<ActionState> {
  const investor = await investorOrganisation()
  if ("error" in investor) return investor
  const owned = await ownBucket(investor.organisationId, id)
  if ("error" in owned) return owned

  const supabase = createServiceClient()
  const { count, error: countError } = await supabase
    .from("organisation_invoices")
    .select("id", { count: "exact", head: true })
    .eq("buyer_bucket_id", id)
  if (countError) return { error: countError.message }
  if ((count ?? 0) > 0) return { error: "This mandate still has invoices." }

  const { error } = await supabase.from("organisation_buckets").delete().eq("id", id)
  if (error) return { error: error.message }
  return { message: "Mandate deleted." }
}

export async function previewPortalMandate(formData: FormData): Promise<{ error: string } | { preview: MandatePreview }> {
  const investor = await investorOrganisation()
  if (!investor.organisationId) return { error: investor.error ?? "Sign in as an investor." }
  const organisationId = investor.organisationId
  try {
    return await loadMandatePreview(organisationId, formData)
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The database did not respond." }
  }
}

export async function createSellerInvoice(_state: ActionState, formData: FormData): Promise<ActionState> {
  const seller = await sellerOrganisation()
  if ("error" in seller) return seller
  formData.set("seller_organisation_id", seller.organisationId)
  const result = await createInvoice(null, formData)
  if (!result?.error) refreshPortals()
  return result
}
