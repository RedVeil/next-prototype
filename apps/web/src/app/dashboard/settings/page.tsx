import Link from "next/link"
import { redirect } from "next/navigation"
import { walletSession } from "../../portal/session"
import { createServiceClient } from "@/lib/supabase/service"
import { DashboardError } from "../view"
import { TelegramSettings } from "./form"

export const dynamic = "force-dynamic"

export default async function SettingsPage() {
  let session: Awaited<ReturnType<typeof walletSession>> = null
  let detail = ""

  try {
    session = await walletSession()
  } catch (error) {
    detail = error instanceof Error ? error.message : "The database did not respond."
  }

  if (detail) return <DashboardError detail={detail} />
  if (!session) redirect("/login")

  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from("identities")
    .select("telegram_chat_id, telegram_notifications")
    .eq("id", session.id)
    .maybeSingle()
  if (error) return <DashboardError detail={error.message} />

  const chatId = typeof data?.telegram_chat_id === "string" ? data.telegram_chat_id : ""

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-10">
      <Link href="/dashboard" className="text-sm font-medium text-neutral-900 underline">
        Dashboard
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <TelegramSettings chatId={chatId} enabled={data?.telegram_notifications === true} />
    </main>
  )
}
