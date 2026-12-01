import { createHmac, timingSafeEqual } from "node:crypto"
import type { WalletSession } from "./session"

const signInError = "Sign in to continue."
const originError = "Open the app to continue."
const adminCookieName = "portal-admin"
const adminMaxAgeMs = 12 * 60 * 60 * 1000

export function adminPasswordMatches(password: string) {
  const expected = process.env.ADMIN_PASSWORD ?? ""
  if (!expected || !password) return false
  const left = Buffer.from(password)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function adminCookieValue(now = Date.now()) {
  const secret = process.env.ADMIN_PASSWORD ?? ""
  if (!secret) return null
  const exp = String(now + adminMaxAgeMs)
  const sig = createHmac("sha256", secret).update(exp).digest("base64url")
  return `${exp}.${sig}`
}

export function adminCookieValid(token: string | undefined, now = Date.now()) {
  const secret = process.env.ADMIN_PASSWORD ?? ""
  if (!secret || !token) return false
  const dot = token.lastIndexOf(".")
  if (dot <= 0) return false
  const exp = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  const expected = createHmac("sha256", secret).update(exp).digest("base64url")
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false
  const expires = Number(exp)
  return Number.isFinite(expires) && expires > now
}

export { adminCookieName, adminMaxAgeMs }

export function clientOriginAllowed(origin: string | null, host: string | null) {
  if (!origin || !host) return false
  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    return false
  }
  const expected = host.split(",")[0]?.trim()
  if (!expected) return false
  return originHost.toLowerCase() === expected.toLowerCase()
}

function requestHost(forwarded: string | null, host: string | null) {
  const forwardedHost = forwarded?.split(",")[0]?.trim()
  return forwardedHost || host
}

export async function requireClient(): Promise<{ error: string } | null> {
  const { headers } = await import("next/headers")
  const incoming = await headers()
  const origin = incoming.get("origin")
  const host = requestHost(incoming.get("x-forwarded-host"), incoming.get("host"))
  // A server action post carries next-action. Those posts must send this app's origin.
  // A document load does not, and the session cookie is the check there.
  if (incoming.get("next-action")) {
    if (!clientOriginAllowed(origin, host)) return { error: originError }
    return null
  }
  if (origin && !clientOriginAllowed(origin, host)) return { error: originError }
  return null
}

export async function requireUser(): Promise<{ error: string } | { session: WalletSession }> {
  const client = await requireClient()
  if (client) return client
  const { walletSession } = await import("./session")
  try {
    const session = await walletSession()
    if (!session?.organisationId) return { error: signInError }
    return { session }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The database did not respond." }
  }
}

export async function requireAdmin(): Promise<{ ok: true } | { password: true } | { error: string }> {
  const client = await requireClient()
  if (client) return client
  if (!process.env.ADMIN_PASSWORD) return { error: "Admin sign-in is not configured." }
  const { cookies } = await import("next/headers")
  const token = (await cookies()).get(adminCookieName)?.value
  if (!adminCookieValid(token)) return { password: true }
  return { ok: true }
}
