import { redirect } from "next/navigation"
import { walletSession } from "../portal/session"
import { DashboardError, DashboardView } from "./view"

export const dynamic = "force-dynamic"

export default async function DashboardPage() {
  let session: Awaited<ReturnType<typeof walletSession>> = null
  let detail = ""

  try {
    session = await walletSession()
  } catch (error) {
    detail = error instanceof Error ? error.message : "The database did not respond."
  }

  if (detail) return <DashboardError detail={detail} />
  if (!session) redirect("/login")
  return <DashboardView session={session} />
}
