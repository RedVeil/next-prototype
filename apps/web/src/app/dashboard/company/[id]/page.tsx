import Link from "next/link"
import { redirect } from "next/navigation"
import { loadUsdRate } from "@/app/match/rate"
import { loadCompanyBooks } from "../../../portal/company-stats-data"
import { CompanyBooksView } from "../../../portal/company-stats-view"
import { requireAdmin, requireUser } from "../../../portal/guard"
import { DashboardError } from "../../view"

export const dynamic = "force-dynamic"

export default async function CompanyStatsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser()
  if (!("session" in user)) {
    const admin = await requireAdmin()
    if (!("ok" in admin)) redirect("/login")
  }

  const { id } = await params
  if (!id.trim()) return <DashboardError detail="That company could not be found." />

  try {
    const usdRate = await loadUsdRate()
    const books = await loadCompanyBooks(id, usdRate)
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-10">
        <Link href="/dashboard" className="text-sm font-medium text-neutral-900 underline">
          Dashboard
        </Link>
        <CompanyBooksView books={books} />
      </main>
    )
  } catch (error) {
    const detail = error instanceof Error ? error.message : "That company could not be found."
    return <DashboardError detail={detail} />
  }
}
