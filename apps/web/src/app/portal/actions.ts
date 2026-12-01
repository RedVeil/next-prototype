"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { isValidClassicAddress } from "xrpl"
import { createServiceClient } from "@/lib/supabase/service"
import { portalUserCookie } from "./session"

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
  }
}

export async function loginWithWallet(address: string): Promise<{ error: string } | void> {
  if (!isValidClassicAddress(address)) return { error: "Connect a classic XRPL address." }

  const supabase = createServiceClient()
  const { data, error } = await supabase.from("identities").select("id").eq("xrpl_address", address)
  if (error) return { error: error.message }

  const rows = data ?? []
  if (rows.length === 0) redirect("/signup")
  if (rows.length > 1) return { error: "More than one account uses this address." }

  const id = rows[0]?.id
  if (typeof id !== "string" || !id) return { error: "The account could not be read." }

  const store = await cookies()
  store.set(portalUserCookie, id, cookieOptions())
  redirect("/dashboard")
}

export async function signupWithWallet(address: string): Promise<{ error: string } | void> {
  if (!isValidClassicAddress(address)) return { error: "Connect a classic XRPL address." }

  const supabase = createServiceClient()
  const existing = await supabase.from("identities").select("id").eq("xrpl_address", address)
  if (existing.error) return { error: existing.error.message }
  const rows = existing.data ?? []
  if (rows.length > 1) return { error: "More than one account uses this address." }
  if (rows.length === 1 && typeof rows[0]?.id === "string") {
    const store = await cookies()
    store.set(portalUserCookie, rows[0].id, cookieOptions())
    redirect("/dashboard")
  }

  const label = `${address.slice(0, 6)}…${address.slice(-4)}`
  const identity = await supabase
    .from("identities")
    .insert({ login: address, username: label, xrpl_address: address })
    .select("id")
    .single()
  if (identity.error || !identity.data) return { error: identity.error?.message ?? "The account could not be created." }

  const identityId = identity.data.id as string
  const organisation = await supabase
    .from("organisations")
    .insert({
      legal_name: `Wallet ${label}`,
      company_id: address,
      country: "BR",
      description: "",
      xrpl_address: address,
    })
    .select("id")
    .single()
  if (organisation.error || !organisation.data) {
    await supabase.from("identities").delete().eq("id", identityId)
    return { error: organisation.error?.message ?? "The organisation could not be created." }
  }

  const member = await supabase
    .from("organisation_members")
    .insert({ identity_id: identityId, organisation_id: organisation.data.id })
    .select("id")
    .single()
  if (member.error || !member.data) {
    await supabase.from("organisations").delete().eq("id", organisation.data.id as string)
    await supabase.from("identities").delete().eq("id", identityId)
    return { error: member.error?.message ?? "The membership could not be created." }
  }

  const roles = await supabase.from("membership_roles").insert([
    { member_id: member.data.id, role: "seller" },
    { member_id: member.data.id, role: "investor" },
  ])
  if (roles.error) {
    await supabase.from("identities").delete().eq("id", identityId)
    await supabase.from("organisations").delete().eq("id", organisation.data.id as string)
    return { error: roles.error.message }
  }

  const store = await cookies()
  store.set(portalUserCookie, identityId, cookieOptions())
  redirect("/dashboard")
}

export async function logoutWallet() {
  const store = await cookies()
  store.delete(portalUserCookie)
  redirect("/")
}
