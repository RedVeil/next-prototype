import { isValidClassicAddress } from "xrpl"
import { requireAdmin } from "../../../portal/guard"
import { walletSessionByAddress } from "../../../portal/session"
import { AdminLogin } from "../login"
import { DashboardError, DashboardView } from "../../view"

export const dynamic = "force-dynamic"

export default async function AdminDashboardPage({ params }: { params: Promise<{ user: string }> }) {
  const admin = await requireAdmin()
  if ("password" in admin) return <AdminLogin />
  if ("error" in admin) return <DashboardError detail={admin.error} />

  const { user } = await params
  if (!isValidClassicAddress(user)) return <DashboardError detail="That address is not a classic XRPL address." />

  let session: Awaited<ReturnType<typeof walletSessionByAddress>> = null
  let detail = ""

  try {
    session = await walletSessionByAddress(user)
  } catch (error) {
    detail = error instanceof Error ? error.message : "The database did not respond."
  }

  if (detail) return <DashboardError detail={detail} />
  if (!session) return <DashboardError detail="No account uses this address." />
  return <DashboardView session={session} viewAddress={user} />
}
