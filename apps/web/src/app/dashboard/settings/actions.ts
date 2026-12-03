"use server"

import { revalidatePath } from "next/cache"
import type { ActionState } from "@/app/sandbox/actions"
import { requireUser } from "@/app/portal/guard"
import { createServiceClient } from "@/lib/supabase/service"
import { sendTelegram, telegramTestMessage, validChatId } from "@/notify/telegram"

function text(formData: FormData, name: string) {
  const value = formData.get(name)
  return typeof value === "string" ? value.trim() : ""
}

export async function saveTelegramSettings(_state: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser()
  if ("error" in user) return user
  const chatId = text(formData, "telegram_chat_id")
  const enabled = formData.get("telegram_notifications") === "on"
  if (chatId && !validChatId(chatId)) return { error: "Enter a Telegram chat id." }
  if (enabled && !chatId) return { error: "Enter a Telegram chat id." }
  const supabase = createServiceClient()
  const { error } = await supabase
    .from("identities")
    .update({
      telegram_chat_id: chatId || null,
      telegram_notifications: enabled,
    })
    .eq("id", user.session.id)
  if (error) return { error: error.message }
  revalidatePath("/dashboard/settings")
  return { message: enabled ? "Telegram notifications are on." : "Telegram notifications are off." }
}

export async function sendTelegramTest(): Promise<ActionState> {
  const user = await requireUser()
  if ("error" in user) return user
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from("identities")
    .select("telegram_chat_id")
    .eq("id", user.session.id)
    .maybeSingle()
  if (error) return { error: error.message }
  const chatId = typeof data?.telegram_chat_id === "string" ? data.telegram_chat_id.trim() : ""
  if (!validChatId(chatId)) return { error: "Save a chat id first." }
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) return { error: "The bot is not configured." }
  const sent = await sendTelegram(chatId, telegramTestMessage)
  if ("error" in sent) return sent
  return { message: "Test message sent." }
}
