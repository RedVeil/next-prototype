"use client"

import { useActionState } from "react"
import { Card } from "@/app/ui/card"
import { Field } from "@/app/ui/field"
import { saveTelegramSettings, sendTelegramTest } from "./actions"

const inputClass =
  "mt-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-400"

export function TelegramSettings({ chatId, enabled }: { chatId: string; enabled: boolean }) {
  const [saved, save, saving] = useActionState(saveTelegramSettings, null)
  const [tested, test, testing] = useActionState(sendTelegramTest, null)

  return (
    <Card as="section" variant="surface" padding="lg">
      <h2 className="text-lg font-semibold tracking-tight">Telegram</h2>
      <p className="mt-1 text-sm text-muted">Message the bot once, then paste the chat id.</p>
      <form action={save} className="mt-4 grid max-w-md gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="telegram_notifications" defaultChecked={enabled} className="size-4" />
          Auction notifications
        </label>
        <Field label="Chat id">
          <input name="telegram_chat_id" defaultValue={chatId} autoComplete="off" className={inputClass} />
        </Field>
        <button
          type="submit"
          disabled={saving}
          className="w-fit rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {saving ? "Saving" : "Save"}
        </button>
        {saved?.error ? <p className="text-sm text-red-700">{saved.error}</p> : null}
        {saved?.message ? <p className="text-sm text-muted">{saved.message}</p> : null}
      </form>
      <form action={test} className="mt-4">
        <button
          type="submit"
          disabled={testing}
          className="rounded-lg border border-border bg-white px-3 py-2 text-sm disabled:opacity-60"
        >
          {testing ? "Sending" : "Send test"}
        </button>
        {tested?.error ? <p className="mt-2 text-sm text-red-700">{tested.error}</p> : null}
        {tested?.message ? <p className="mt-2 text-sm text-muted">{tested.message}</p> : null}
      </form>
    </Card>
  )
}
