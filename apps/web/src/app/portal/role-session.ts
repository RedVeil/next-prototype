import { cache } from "react"
import { requireClient } from "./guard"
import { walletSession, type PortalRole } from "./session"

export const actingOrganisation = cache(async (role: PortalRole) => {
  const client = await requireClient()
  if (client) throw new Error(client.error)
  const signedIn = await walletSession()
  if (!signedIn?.organisationId || !signedIn.roles.includes(role)) return null
  return { organisationId: signedIn.organisationId, identityId: signedIn.id }
})
