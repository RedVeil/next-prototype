import { createServiceClient } from "../lib/supabase/service"

const chatIdPattern = /^-?[0-9]{1,20}$/

export const telegramTestMessage = "Auction notifications are connected."

let reportedMissingToken = false

export function validChatId(value: string) {
  return chatIdPattern.test(value)
}

export function inviteMessage(documentId: string, mandate: string) {
  return `${documentId} matches ${mandate}. You are invited to bid.`
}

export function offerMessage(documentId: string, rlusd: string) {
  return `New offer on ${documentId}: ${rlusd} RLUSD.`
}

export function declinedMessage(documentId: string, organisation: string) {
  return `${organisation} declined ${documentId}.`
}

export function withdrawnMessage(documentId: string) {
  return `A bid on ${documentId} was withdrawn.`
}

export function lostMessage(documentId: string) {
  return `Your offer on ${documentId} was not selected.`
}

export function failedMessage(documentId: string) {
  return `The offer on ${documentId} failed.`
}

export function soldSellerMessage(documentId: string) {
  return `${documentId} sold.`
}

export function soldWinnerMessage(documentId: string) {
  return `Your offer on ${documentId} won.`
}

export function closedMessage(documentId: string) {
  return `The auction for ${documentId} closed.`
}

export function chatIdsFromMembers(rows: { telegram_chat_id: unknown; telegram_notifications: unknown }[]) {
  const ids: string[] = []
  for (const row of rows) {
    if (row.telegram_notifications !== true) continue
    const chatId = typeof row.telegram_chat_id === "string" ? row.telegram_chat_id.trim() : ""
    if (!validChatId(chatId)) continue
    ids.push(chatId)
  }
  return [...new Set(ids)]
}

function botToken() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? ""
  if (token) return token
  if (!reportedMissingToken) {
    reportedMissingToken = true
    console.error("Telegram notice skipped. The bot is not configured.")
  }
  return ""
}

export async function sendTelegram(chatId: string, text: string) {
  const token = botToken()
  if (!token) return { error: "The bot is not configured." }
  if (!validChatId(chatId)) {
    console.error("Telegram notice skipped. The chat id is not valid.")
    return { error: "Enter a Telegram chat id." }
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    })
    const body = (await response.json().catch(() => null)) as { ok?: boolean; description?: string } | null
    if (!response.ok || !body?.ok) {
      console.error("Telegram notice failed.", body?.description ?? response.status)
      return { error: "Telegram did not accept the message." }
    }
    return { ok: true as const }
  } catch (error) {
    console.error("Telegram notice failed.", error instanceof Error ? error.message : error)
    return { error: "Telegram did not accept the message." }
  }
}

export async function notifyOrganisations(organisationIds: string[], text: string) {
  const ids = [...new Set(organisationIds.filter((id) => id.length > 0))]
  if (ids.length === 0 || !text.trim()) return
  if (!botToken()) return
  try {
    const supabase = createServiceClient()
    const members = await supabase.from("organisation_members").select("identity_id").in("organisation_id", ids)
    if (members.error) {
      console.error("Telegram notice failed.", members.error.message)
      return
    }
    const identityIds = [...new Set((members.data ?? []).map((row) => String(row.identity_id)).filter((id) => id.length > 0))]
    if (identityIds.length === 0) return
    const identities = await supabase
      .from("identities")
      .select("telegram_chat_id, telegram_notifications")
      .in("id", identityIds)
      .eq("telegram_notifications", true)
    if (identities.error) {
      console.error("Telegram notice failed.", identities.error.message)
      return
    }
    const chatIds = chatIdsFromMembers(identities.data ?? [])
    await Promise.all(chatIds.map((chatId) => sendTelegram(chatId, text)))
  } catch (error) {
    console.error("Telegram notice failed.", error instanceof Error ? error.message : error)
  }
}
