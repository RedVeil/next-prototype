import { cache } from "react"
import { walletSession, type PortalRole } from "./session"

export const actingOrganisation = cache(async (role: PortalRole) => {
  const signedIn = await walletSession()
  if (!signedIn?.organisationId || !signedIn.roles.includes(role)) return null
  return { organisationId: signedIn.organisationId, identityId: signedIn.id }
})
