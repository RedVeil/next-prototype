import { requireAdmin } from "../portal/guard"
import { AdminLogin } from "../dashboard/admin/login"
import { DashboardError } from "../dashboard/view"
import { DesignGallery } from "./gallery"

export const dynamic = "force-dynamic"

export default async function DesignPage() {
  const admin = await requireAdmin()
  if ("password" in admin) return <AdminLogin />
  if ("error" in admin) return <DashboardError detail={admin.error} />
  return <DesignGallery />
}
