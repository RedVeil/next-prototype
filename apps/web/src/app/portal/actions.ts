"use server"

import { randomBytes } from "node:crypto"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { isValidClassicAddress } from "xrpl"
import { openLedgerFee } from "@/auction/ledger"
import { SignatureRejection, verifyWalletSignature, type WalletSignPayload } from "@/auction/verify"
import { withClient } from "@/app/sandbox/ledger"
import { xrplSourceTag } from "@/ledger/source-tag"
import { createServiceClient } from "@/lib/supabase/service"
import { requireClient } from "./guard"
import { portalUserCookie } from "./session"

const signInCookie = "portal-signin"
const signInLedgerMargin = 50

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function accountMissing(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) return false
  const data = error.data
  return Boolean(data) && typeof data === "object" && data !== null && "error" in data && data.error === "actNotFound"
}

type SignInChallenge = {
  address: string
  lastLedger: number
  unsigned: Record<string, unknown>
}

function readChallenge(value: string | undefined): SignInChallenge | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown
    if (!isRecord(parsed) || typeof parsed.address !== "string" || typeof parsed.lastLedger !== "number") return null
    if (!isRecord(parsed.unsigned)) return null
    if (parsed.unsigned.Account !== parsed.address || parsed.unsigned.LastLedgerSequence !== parsed.lastLedger) return null
    return { address: parsed.address, lastLedger: parsed.lastLedger, unsigned: parsed.unsigned }
  } catch {
    return null
  }
}

async function signInFacts(address: string) {
  return withClient(async (client) => {
    const fee = await openLedgerFee(client)
    const ledgerResult = await client.request({ command: "ledger", ledger_index: "validated" })
    const ledger = Number(ledgerResult.result.ledger_index)
    let sequence = 0
    try {
      const info = await client.request({ command: "account_info", account: address, ledger_index: "validated" })
      sequence = info.result.account_data.Sequence
    } catch (error) {
      if (!accountMissing(error)) throw error
    }
    if (!Number.isInteger(fee) || fee < 0 || !Number.isInteger(ledger)) {
      throw new Error("The ledger did not respond.")
    }
    return { sequence, fee: String(fee), lastLedger: ledger + signInLedgerMargin }
  })
}

function signInTransaction(address: string, sequence: number, fee: string, lastLedger: number, nonce: string) {
  return {
    TransactionType: "AccountSet",
    Account: address,
    Fee: fee,
    Sequence: sequence,
    LastLedgerSequence: lastLedger,
    SourceTag: xrplSourceTag(),
    Memos: [
      {
        Memo: {
          MemoType: Buffer.from("login").toString("hex").toUpperCase(),
          MemoData: nonce,
        },
      },
    ],
  }
}

export async function beginSignIn(address: string): Promise<{ error: string } | { transaction: Record<string, unknown> }> {
  const client = await requireClient()
  if (client) return client
  if (!isValidClassicAddress(address)) return { error: "Connect a classic XRPL address." }

  try {
    const facts = await signInFacts(address)
    const nonce = randomBytes(16).toString("hex").toUpperCase()
    const unsigned = signInTransaction(address, facts.sequence, facts.fee, facts.lastLedger, nonce)
    const store = await cookies()
    store.set(
      signInCookie,
      Buffer.from(JSON.stringify({ address, lastLedger: facts.lastLedger, unsigned }), "utf8").toString("base64url"),
      { ...cookieOptions(), maxAge: 300 },
    )
    return { transaction: unsigned }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The ledger did not respond." }
  }
}

async function proveWallet(address: string, payload: WalletSignPayload): Promise<{ error: string } | null> {
  const client = await requireClient()
  if (client) return client
  if (!isValidClassicAddress(address)) return { error: "Connect a classic XRPL address." }

  const store = await cookies()
  const challenge = readChallenge(store.get(signInCookie)?.value)
  store.delete(signInCookie)
  if (!challenge || challenge.address !== address) return { error: "Sign the wallet prompt again." }

  try {
    verifyWalletSignature(payload, {
      account: address,
      signer: address,
      unsigned: challenge.unsigned,
      lastLedger: challenge.lastLedger,
    })
  } catch (error) {
    if (error instanceof SignatureRejection) return { error: error.message }
    return { error: "The wallet signature is not valid." }
  }
  return null
}

export async function loginWithWallet(address: string, payload: WalletSignPayload): Promise<{ error: string } | void> {
  const proof = await proveWallet(address, payload)
  if (proof) return proof

  const supabase = createServiceClient()
  const { data, error } = await supabase.from("identities").select("id").eq("xrpl_address", address)
  if (error) return { error: error.message }

  const rows = data ?? []
  if (rows.length === 0) redirect("/signup")
  if (rows.length > 1) return { error: "More than one account uses this address." }

  const id = rows[0]?.id
  if (typeof id !== "string" || !id) return { error: "The account could not be read." }

  const store = await cookies()
  store.set(portalUserCookie, id, cookieOptions())
  redirect("/dashboard")
}

export async function signupWithWallet(address: string, payload: WalletSignPayload): Promise<{ error: string } | void> {
  const proof = await proveWallet(address, payload)
  if (proof) return proof

  const supabase = createServiceClient()
  const existing = await supabase.from("identities").select("id").eq("xrpl_address", address)
  if (existing.error) return { error: existing.error.message }
  const rows = existing.data ?? []
  if (rows.length > 1) return { error: "More than one account uses this address." }
  if (rows.length === 1 && typeof rows[0]?.id === "string") {
    const store = await cookies()
    store.set(portalUserCookie, rows[0].id, cookieOptions())
    redirect("/dashboard")
  }

  const label = `${address.slice(0, 6)}…${address.slice(-4)}`
  const identity = await supabase
    .from("identities")
    .insert({ login: address, username: label, xrpl_address: address })
    .select("id")
    .single()
  if (identity.error || !identity.data) return { error: identity.error?.message ?? "The account could not be created." }

  const identityId = identity.data.id as string
  const organisation = await supabase
    .from("organisations")
    .insert({
      legal_name: `Wallet ${label}`,
      company_id: address,
      country: "BR",
      description: "",
      xrpl_address: address,
    })
    .select("id")
    .single()
  if (organisation.error || !organisation.data) {
    await supabase.from("identities").delete().eq("id", identityId)
    return { error: organisation.error?.message ?? "The organisation could not be created." }
  }

  const member = await supabase
    .from("organisation_members")
    .insert({ identity_id: identityId, organisation_id: organisation.data.id })
    .select("id")
    .single()
  if (member.error || !member.data) {
    await supabase.from("organisations").delete().eq("id", organisation.data.id as string)
    await supabase.from("identities").delete().eq("id", identityId)
    return { error: member.error?.message ?? "The membership could not be created." }
  }

  const roles = await supabase.from("membership_roles").insert([
    { member_id: member.data.id, role: "seller" },
    { member_id: member.data.id, role: "investor" },
  ])
  if (roles.error) {
    await supabase.from("identities").delete().eq("id", identityId)
    await supabase.from("organisations").delete().eq("id", organisation.data.id as string)
    return { error: roles.error.message }
  }

  const store = await cookies()
  store.set(portalUserCookie, identityId, cookieOptions())
  redirect("/dashboard")
}

export async function logoutWallet() {
  const store = await cookies()
  store.delete(portalUserCookie)
  redirect("/login")
}
