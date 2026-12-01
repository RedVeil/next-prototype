"use server"

import { cookies } from "next/headers"
import { adminCookieName, adminCookieValue, adminMaxAgeMs, adminPasswordMatches, requireClient } from "../../portal/guard"

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: Math.floor(adminMaxAgeMs / 1000),
  }
}

export async function unlockAdmin(password: string): Promise<{ error: string } | void> {
  const client = await requireClient()
  if (client) return client
  if (!process.env.ADMIN_PASSWORD) return { error: "Admin sign-in is not configured." }
  if (!adminPasswordMatches(password)) return { error: "That password is wrong." }
  const value = adminCookieValue()
  if (!value) return { error: "Admin sign-in is not configured." }
  const store = await cookies()
  store.set(adminCookieName, value, cookieOptions())
}
