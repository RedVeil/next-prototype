import { Client } from "xrpl"

const UNKNOWN_LEDGER_LIMIT_MS = 90_000
const CONNECT_LIMIT_MS = 180_000
const CONNECT_TIMEOUT_MS = 10_000

// One socket for this tab. Holders are the dashboard and any watch still running.
let sessionUrl = ""
let sessionUsers = 0
let sessionGeneration = 0
let sessionClient: Client | null = null
let sessionConnect: Promise<Client> | null = null

export function retainLedgerSession(nextUrl: string) {
  if (!nextUrl) return false
  if (sessionUrl && sessionUrl !== nextUrl) dropSession()
  sessionUrl = nextUrl
  sessionUsers += 1
  return true
}

export function releaseLedgerSession() {
  sessionUsers = Math.max(0, sessionUsers - 1)
  if (sessionUsers === 0) dropSession()
}

export function connectLedgerSession() {
  void sessionClientFor().catch(() => {})
}

function dropSession() {
  sessionGeneration += 1
  const current = sessionClient
  sessionClient = null
  sessionConnect = null
  if (current?.isConnected()) void current.disconnect()
}

function forgetSession(failed: Client) {
  if (sessionClient !== failed) return
  sessionClient = null
  if (failed.isConnected()) void failed.disconnect()
}

async function sessionClientFor() {
  if (sessionClient?.isConnected()) return sessionClient
  if (sessionClient) forgetSession(sessionClient)
  if (sessionConnect) return sessionConnect
  const generation = sessionGeneration
  const url = sessionUrl
  const pending = (async () => {
    const client = new Client(url, { connectionTimeout: CONNECT_TIMEOUT_MS })
    try {
      await client.connect()
    } catch (error) {
      if (client.isConnected()) void client.disconnect()
      throw error
    }
    if (generation !== sessionGeneration || url !== sessionUrl) {
      if (client.isConnected()) await client.disconnect()
      throw new Error("The ledger session closed.")
    }
    sessionClient = client
    return client
  })()
  sessionConnect = pending.finally(() => {
    if (sessionConnect === pending) sessionConnect = null
  })
  return sessionConnect
}

export type WatchOutcome =
  | { status: "included"; lastLedger: number | null }
  | { status: "rejected"; detail: string }
  | { status: "unavailable"; detail: string }
  | { status: "stopped" }

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

function txnNotFound(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) return false
  const data = error.data
  return Boolean(data && typeof data === "object" && "error" in data && data.error === "txnNotFound")
}

function resultCode(meta: unknown) {
  if (!meta || typeof meta !== "object") return ""
  const code = (meta as { TransactionResult?: unknown }).TransactionResult
  return typeof code === "string" ? code : ""
}

function lastLedgerFrom(tx: unknown) {
  if (!tx || typeof tx !== "object") return null
  const row = tx as { LastLedgerSequence?: unknown; tx_json?: unknown }
  if (typeof row.LastLedgerSequence === "number") return row.LastLedgerSequence
  if (!row.tx_json || typeof row.tx_json !== "object") return null
  const sequence = (row.tx_json as { LastLedgerSequence?: unknown }).LastLedgerSequence
  return typeof sequence === "number" ? sequence : null
}

export function lastLedgerSequence(tx: unknown) {
  if (!tx || typeof tx !== "object") return null
  const sequence = (tx as { LastLedgerSequence?: unknown }).LastLedgerSequence
  return typeof sequence === "number" && Number.isFinite(sequence) ? sequence : null
}

export function canonicalHash(hash: string) {
  const trimmed = hash.trim()
  if (!/^[A-Fa-f0-9]{64}$/.test(trimmed)) return null
  return trimmed.toUpperCase()
}

export async function watchLedgerHash(
  socketUrl: string,
  hash: string,
  lastLedger: number | null,
  signal: AbortSignal,
): Promise<WatchOutcome> {
  if (!socketUrl) return { status: "rejected", detail: "The ledger connection is not configured." }
  const held = retainLedgerSession(socketUrl)
  const started = Date.now()
  let expiry = lastLedger
  try {
    while (!signal.aborted) {
      let client: Client
      try {
        client = await sessionClientFor()
      } catch {
        if (Date.now() - started > (expiry === null ? UNKNOWN_LEDGER_LIMIT_MS : CONNECT_LIMIT_MS)) {
          return { status: "unavailable", detail: "The ledger connection failed." }
        }
        await delay(1000, signal)
        continue
      }
      const outcome = await readValidated(client, hash)
      if (outcome.status === "included" || outcome.status === "rejected") {
        return outcome.status === "included" ? { status: "included", lastLedger: outcome.lastLedger ?? expiry } : outcome
      }
      if (outcome.lastLedger !== null) expiry = outcome.lastLedger
      if (signal.aborted) return { status: "stopped" }
      let latest = 0
      try {
        latest = await client.getLedgerIndex()
      } catch {
        if (!client.isConnected()) forgetSession(client)
        latest = 0
      }
      if (expiry !== null && latest > expiry) {
        const again = await readValidated(client, hash)
        if (again.status === "included" || again.status === "rejected") {
          return again.status === "included" ? { status: "included", lastLedger: again.lastLedger ?? expiry } : again
        }
        return { status: "rejected", detail: "The transaction was not included before it expired." }
      }
      if (expiry === null && Date.now() - started > UNKNOWN_LEDGER_LIMIT_MS) {
        return { status: "rejected", detail: "The transaction was not included before it expired." }
      }
      await delay(1000, signal)
    }
    return { status: "stopped" }
  } finally {
    if (held) releaseLedgerSession()
  }
}

export async function watchLedgerHashes(
  socketUrl: string,
  hashes: string[],
  lastLedger: number | null,
  signal: AbortSignal,
): Promise<WatchOutcome> {
  const unique = [...new Set(hashes.map((hash) => canonicalHash(hash)).filter((hash): hash is string => Boolean(hash)))]
  if (unique.length === 0) return { status: "rejected", detail: "No transaction hashes were provided." }
  const held = retainLedgerSession(socketUrl)
  let latestLedger = lastLedger
  try {
    for (const hash of unique) {
      const outcome = await watchLedgerHash(socketUrl, hash, latestLedger, signal)
      if (outcome.status !== "included") return outcome
      if (outcome.lastLedger !== null) latestLedger = outcome.lastLedger
    }
    return { status: "included", lastLedger: latestLedger }
  } finally {
    if (held) releaseLedgerSession()
  }
}

async function readValidated(
  client: Client,
  hash: string,
): Promise<{ status: "included"; lastLedger: number | null } | { status: "rejected"; detail: string } | { status: "pending"; lastLedger: number | null }> {
  try {
    const found = (await client.request({ command: "tx", transaction: hash })).result
    const lastLedger = lastLedgerFrom(found)
    if (!found.validated) return { status: "pending", lastLedger }
    const code = resultCode(found.meta)
    if (code === "tesSUCCESS") return { status: "included", lastLedger }
    return { status: "rejected", detail: code || "The ledger rejected the transaction." }
  } catch (error) {
    if (txnNotFound(error)) return { status: "pending", lastLedger: null }
    return { status: "pending", lastLedger: null }
  }
}

/** @deprecated Use watchLedgerHash */
export const watchFundsTransaction = watchLedgerHash
