import { cache } from "react"
import { portalSession, walletSession } from "./session"
import type { PortalRole } from "./users"

export const actingOrganisation = cache(async (role: PortalRole) => {
  const signedIn = await walletSession()
  if (signedIn?.organisationId && signedIn.roles.includes(role)) {
    return { organisationId: signedIn.organisationId, identityId: signedIn.id }
  }
  const session = await portalSession(role)
  if (!session?.organisationId) return null
  return { organisationId: session.organisationId, identityId: session.id }
})
