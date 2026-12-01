import { cookies } from "next/headers"
import { cache } from "react"
import { createServiceClient } from "@/lib/supabase/service"
import { loadPortalUsers, type PortalRole } from "./users"

const cookieName: Record<PortalRole, string> = {
  investor: "portal-investor",
  seller: "portal-seller",
}

export const portalUserCookie = "portal-user"

export function portalCookie(role: PortalRole) {
  return cookieName[role]
}

export const portalSession = cache(async (role: PortalRole) => {
  const id = (await cookies()).get(cookieName[role])?.value
  if (!id) return null
  const users = await loadPortalUsers(role)
  return users.find((user) => user.id === id) ?? null
})

export type WalletSession = {
  id: string
  username: string
  address: string
  organisationId: string
  organisation: string
  roles: PortalRole[]
}

type IdentityRow = {
  id: unknown
  username: unknown
  xrpl_address: unknown
  organisation_members:
    | {
        organisation_id: unknown
        organisations: { legal_name: unknown } | { legal_name: unknown }[] | null
        membership_roles: { role: unknown }[] | null
      }
    | {
        organisation_id: unknown
        organisations: { legal_name: unknown } | { legal_name: unknown }[] | null
        membership_roles: { role: unknown }[] | null
      }[]
    | null
}

const identitySelect =
  "id, username, xrpl_address, organisation_members(organisation_id, organisations(legal_name), membership_roles(role))"

function asPortalRole(value: unknown): PortalRole | null {
  return value === "seller" || value === "investor" ? value : null
}

function sessionFromRow(row: IdentityRow): WalletSession {
  if (typeof row.id !== "string" || typeof row.username !== "string") {
    throw new Error("The account could not be read.")
  }
  const member = Array.isArray(row.organisation_members) ? row.organisation_members[0] : row.organisation_members
  const organisation = member?.organisations
  const organisationName = Array.isArray(organisation) ? organisation[0] : organisation
  const roles = [...new Set((member?.membership_roles ?? []).map((entry) => asPortalRole(entry.role)).filter((role): role is PortalRole => Boolean(role)))]
  return {
    id: row.id,
    username: row.username,
    address: typeof row.xrpl_address === "string" ? row.xrpl_address : "",
    organisationId: typeof member?.organisation_id === "string" ? member.organisation_id : "",
    organisation: typeof organisationName?.legal_name === "string" ? organisationName.legal_name : "",
    roles,
  }
}

export const walletSession = cache(async (): Promise<WalletSession | null> => {
  const id = (await cookies()).get(portalUserCookie)?.value
  if (!id) return null

  const supabase = createServiceClient()
  const identity = await supabase.from("identities").select(identitySelect).eq("id", id).maybeSingle()
  if (identity.error) throw new Error(identity.error.message)
  if (!identity.data) return null
  return sessionFromRow(identity.data as IdentityRow)
})

export const walletSessionByAddress = cache(async (address: string): Promise<WalletSession | null> => {
  const supabase = createServiceClient()
  const identities = await supabase.from("identities").select(identitySelect).eq("xrpl_address", address)
  if (identities.error) throw new Error(identities.error.message)

  const rows = identities.data ?? []
  if (rows.length === 0) return null
  if (rows.length > 1) throw new Error("More than one account uses this address.")

  const row = rows[0]
  if (!row) throw new Error("The account could not be read.")
  return sessionFromRow(row as IdentityRow)
})
