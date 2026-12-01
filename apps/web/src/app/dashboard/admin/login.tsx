"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import { unlockAdmin } from "./unlock"

export function AdminLogin() {
  const router = useRouter()
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      const result = await unlockAdmin(password)
      if (result?.error) {
        setError(result.error)
        return
      }
      setPassword("")
      router.refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The admin password could not be checked.")
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <form onSubmit={(event) => void submit(event)} className="grid w-full max-w-md gap-4 rounded-2xl border border-border bg-surface p-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <p className="mt-2 text-sm text-muted">Enter the admin password. Your wallet account stays separate.</p>
        </div>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
        />
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button
          type="submit"
          disabled={pending || !password}
          className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {pending ? "Checking" : "Continue"}
        </button>
      </form>
    </main>
  )
}
