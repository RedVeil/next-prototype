"use client"

import { useEffect, useSyncExternalStore, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { isWalletError, WalletErrorCode } from "xrpl-connect"
import { canonicalHash, connectLedgerSession, lastLedgerSequence, releaseLedgerSession, retainLedgerSession, watchLedgerHashes } from "./ledger-watch"

export type ProcessStatus =
  | "signing"
  | "submitted"
  | "accepted"
  | "included"
  | "completed"
  | "rejected"
  | "failed"

export type ProcessToast = {
  id: string
  title: string
  status: ProcessStatus
  detail: string
  hashes: string[]
  retryable: boolean
  hidden: boolean
  expiresAt: number
}

export type SettleResult = { error?: string; message?: string; pending?: boolean }

type StoredProcess = {
  id: string
  title: string
  hashes: string[]
  lastLedger: number | null
  status: "accepted" | "included"
  settleKey?: string
}

const STORAGE_KEY = "process-watches"
const TOAST_MS = 5000

let toasts: ProcessToast[] = []
let socketUrl = ""
const listeners = new Set<() => void>()
const settledListeners = new Set<() => void>()
const refreshed = new Set<string>()
const settles = new Map<string, () => Promise<SettleResult>>()
let settledTick = 0

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getToasts() {
  return toasts
}

function reveal(toast: ProcessToast, patch: Partial<ProcessToast> = {}) {
  const merged = { ...toast, ...patch }
  const stays = merged.status === "failed" || merged.status === "rejected"
  const next: ProcessToast = {
    ...merged,
    hidden: false,
    expiresAt: stays ? Number.POSITIVE_INFINITY : Date.now() + TOAST_MS,
  }
  // The latest stage of an action is the one on screen. An older toast for that same title is closed.
  const rest = toasts
    .filter((entry) => entry.id !== next.id)
    .map((entry) => (entry.title === next.title && !entry.hidden ? { ...entry, hidden: true } : entry))
  toasts = [...rest, next]
  emit()
  return next
}

function hideExpired() {
  const now = Date.now()
  let changed = false
  const next = toasts.map((toast) => {
    if (toast.hidden || toast.expiresAt > now) return toast
    changed = true
    return { ...toast, hidden: true }
  })
  if (!changed) return
  toasts = next
  emit()
}

function patchToast(id: string, patch: Partial<ProcessToast>) {
  const toast = toasts.find((entry) => entry.id === id)
  if (!toast) return
  const next = reveal(toast, patch)
  // Completed and failed are the points where the saved auction status can differ from the last fetch.
  if ((next.status === "completed" || next.status === "failed") && next.status !== toast.status) markSettled()
}

function markSettled() {
  settledTick += 1
  for (const listener of settledListeners) listener()
}

function subscribeSettled(listener: () => void) {
  settledListeners.add(listener)
  return () => {
    settledListeners.delete(listener)
  }
}

function getSettled() {
  return settledTick
}

function getServerSettled() {
  return 0
}

export function useProcessSettled() {
  return useSyncExternalStore(subscribeSettled, getSettled, getServerSettled)
}

function signFailure(error: unknown) {
  if (isWalletError(error) && error.code === WalletErrorCode.SIGN_REJECTED) {
    return "The wallet rejected the transaction."
  }
  return error instanceof Error ? error.message : "The process could not be signed."
}

function readStored(): StoredProcess[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is StoredProcess => {
      if (!entry || typeof entry !== "object") return false
      const row = entry as StoredProcess
      return (
        typeof row.id === "string" &&
        typeof row.title === "string" &&
        Array.isArray(row.hashes) &&
        row.hashes.every((hash) => typeof hash === "string") &&
        (row.status === "accepted" || row.status === "included") &&
        (row.lastLedger === null || typeof row.lastLedger === "number")
      )
    })
  } catch {
    return []
  }
}

function writeStored(processes: StoredProcess[]) {
  try {
    if (processes.length === 0) sessionStorage.removeItem(STORAGE_KEY)
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(processes))
  } catch {
    // Watching still works when session storage is unavailable.
  }
}

function saveStored(process: StoredProcess) {
  const processes = readStored().filter((entry) => entry.id !== process.id)
  processes.push(process)
  writeStored(processes)
}

function clearStored(id: string) {
  writeStored(readStored().filter((entry) => entry.id !== id))
}

let claimToken = 0
const claims = new Map<string, number>()

function claim(id: string) {
  if (claims.has(id)) return 0
  claimToken += 1
  claims.set(id, claimToken)
  return claimToken
}

function release(id: string, token: number) {
  if (claims.get(id) === token) claims.delete(id)
}

function normalizeHashes(hashes: string[]) {
  return [...new Set(hashes.map((hash) => canonicalHash(hash)).filter((hash): hash is string => Boolean(hash)))]
}

async function runSettle(id: string, settle: () => Promise<SettleResult>) {
  patchToast(id, {
    status: "included",
    detail: "Included in a validated ledger. Updating the app.",
    retryable: false,
  })
  let outcome: SettleResult = { pending: true }
  for (let attempt = 0; attempt < 15; attempt += 1) {
    outcome = await settle()
    if (!outcome.pending) break
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  if (outcome.pending) {
    patchToast(id, {
      status: "failed",
      detail: "The ledger validated the transactions, but the app is still catching up.",
      retryable: true,
    })
    return
  }
  if (outcome.error) {
    patchToast(id, {
      status: "failed",
      detail: outcome.error,
      retryable: true,
    })
    return
  }
  clearStored(id)
  settles.delete(id)
  patchToast(id, {
    status: "completed",
    detail: outcome.message || "Done.",
    retryable: false,
  })
}

async function followProcess(
  toast: ProcessToast,
  hashes: string[],
  lastLedger: number | null,
  settle: () => Promise<SettleResult>,
  phase: "accepted" | "included",
) {
  const token = claim(toast.id)
  if (!token) return
  settles.set(toast.id, settle)
  try {
    if (phase === "accepted") {
      saveStored({
        id: toast.id,
        title: toast.title,
        hashes,
        lastLedger,
        status: "accepted",
      })
      patchToast(toast.id, {
        status: "accepted",
        hashes,
        detail: "Submitted. Waiting for a validated ledger.",
        retryable: false,
      })
      const watched = await watchLedgerHashes(socketUrl, hashes, lastLedger, new AbortController().signal)
      if (watched.status === "stopped") return
      if (watched.status === "unavailable") {
        patchToast(toast.id, { status: "failed", detail: watched.detail, retryable: true })
        return
      }
      if (watched.status === "rejected") {
        clearStored(toast.id)
        settles.delete(toast.id)
        patchToast(toast.id, { status: "rejected", detail: watched.detail, retryable: false })
        return
      }
      saveStored({
        id: toast.id,
        title: toast.title,
        hashes,
        lastLedger: watched.lastLedger,
        status: "included",
      })
    }
    await runSettle(toast.id, settle)
  } finally {
    release(toast.id, token)
  }
}

export function trackProcess(input: {
  title: string
  detail?: string
  hashes: string[]
  lastLedger?: number | null
  settle: () => Promise<SettleResult>
  onDone?: () => void
}) {
  const hashes = normalizeHashes(input.hashes)
  if (hashes.length === 0) {
    const id = crypto.randomUUID()
    reveal({
      id,
      title: input.title,
      status: "rejected",
      detail: "No transaction hashes were returned.",
      hashes: [],
      retryable: false,
      hidden: true,
      expiresAt: 0,
    })
    input.onDone?.()
    return id
  }
  const id = crypto.randomUUID()
  const toast: ProcessToast = reveal({
    id,
    title: input.title,
    status: "submitted",
    detail: input.detail || "Submitted. Watching the ledger.",
    hashes,
    retryable: false,
    hidden: true,
    expiresAt: 0,
  })
  void followProcess(toast, hashes, input.lastLedger ?? null, input.settle, "accepted").finally(() => input.onDone?.())
  return id
}

export function trackSigningProcess<T>(input: {
  title: string
  sign: Promise<T>
  afterSign: (signed: T) => Promise<{
    hashes: string[]
    lastLedger?: number | null
    detail?: string
    done?: SettleResult
  }>
  settle: (signed: T, hashes: string[]) => Promise<SettleResult>
  onDone?: () => void
}) {
  const id = crypto.randomUUID()
  const toast: ProcessToast = reveal({
    id,
    title: input.title,
    status: "signing",
    detail: "Waiting for you to sign.",
    hashes: [],
    retryable: false,
    hidden: true,
    expiresAt: 0,
  })
  void (async () => {
    try {
      const signed = await input.sign
      patchToast(id, { status: "submitted", detail: "Signed. Submitting." })
      const prepared = await input.afterSign(signed)
      if (prepared.done) {
        if (prepared.done.error) {
          patchToast(id, { status: "failed", detail: prepared.done.error, retryable: false })
          return
        }
        if (!prepared.done.pending) {
          patchToast(id, {
            status: "completed",
            detail: prepared.done.message || "Done.",
            hashes: normalizeHashes(prepared.hashes),
            retryable: false,
          })
          return
        }
      }
      const hashes = normalizeHashes(prepared.hashes)
      if (hashes.length === 0) {
        patchToast(id, {
          status: "failed",
          detail: "No transaction hashes were returned after signing.",
          retryable: false,
        })
        return
      }
      const current = toasts.find((entry) => entry.id === id)
      if (!current) return
      patchToast(id, {
        status: "submitted",
        detail: prepared.detail || "Submitted. Watching the ledger.",
        hashes,
      })
      await followProcess(
        { ...current, hashes },
        hashes,
        prepared.lastLedger ?? null,
        () => input.settle(signed, hashes),
        "accepted",
      )
    } catch (error) {
      patchToast(id, { status: "rejected", detail: signFailure(error), retryable: false })
    } finally {
      input.onDone?.()
    }
  })()
  return id
}

export function retryProcess(id: string) {
  const toast = toasts.find((entry) => entry.id === id)
  const settle = settles.get(id)
  if (!toast?.retryable || !settle) return
  const stored = readStored().find((entry) => entry.id === id)
  const hashes = toast.hashes.length > 0 ? toast.hashes : (stored?.hashes ?? [])
  if (hashes.length === 0) {
    void runSettle(id, settle)
    return
  }
  void followProcess(toast, hashes, stored?.lastLedger ?? null, settle, stored?.status ?? "included")
}

export function dismissProcessToast(id: string) {
  const toast = toasts.find((entry) => entry.id === id)
  if (!toast) return
  if (toast.status !== "rejected" && toast.status !== "completed" && toast.status !== "failed") return
  toasts = toasts.filter((entry) => entry.id !== id)
  emit()
}

function resumeStored() {
  for (const process of readStored()) {
    if (claims.has(process.id)) continue
    const settle = settles.get(process.id)
    if (!settle) continue
    const existing = toasts.find((toast) => toast.id === process.id)
    const toast: ProcessToast = existing
      ? reveal(existing)
      : reveal({
          id: process.id,
          title: process.title,
          status: process.status,
          hashes: process.hashes,
          detail:
            process.status === "included"
              ? "Included in a validated ledger. Updating the app."
              : "Submitted. Waiting for a validated ledger.",
          retryable: false,
          hidden: true,
          expiresAt: 0,
        })
    void followProcess(toast, process.hashes, process.lastLedger, settle, process.status)
  }
}

const STATUS_LABEL: Record<ProcessStatus, string> = {
  signing: "Signing",
  submitted: "Submitted",
  accepted: "Accepted",
  included: "Included",
  completed: "Done",
  rejected: "Rejected",
  failed: "Failed",
}

export function ProcessTracker({ socketUrl: nextSocketUrl, children }: { socketUrl: string; children: ReactNode }) {
  const router = useRouter()
  const current = useSyncExternalStore(subscribe, getToasts, getToasts)
  socketUrl = nextSocketUrl

  useEffect(() => {
    const held = retainLedgerSession(nextSocketUrl)
    if (held) connectLedgerSession()
    resumeStored()
    return () => {
      if (held) releaseLedgerSession()
    }
  }, [nextSocketUrl])

  useEffect(() => {
    let completed = false
    for (const toast of current) {
      if (toast.status === "completed" && !refreshed.has(toast.id)) {
        refreshed.add(toast.id)
        completed = true
      }
    }
    if (completed) router.refresh()
  }, [current, router])

  useEffect(() => {
    const now = Date.now()
    const waiting = current.filter((toast) => !toast.hidden && Number.isFinite(toast.expiresAt) && toast.expiresAt > now)
    if (waiting.length === 0) return
    const delay = Math.min(...waiting.map((toast) => toast.expiresAt)) - now
    const timer = window.setTimeout(hideExpired, delay)
    return () => window.clearTimeout(timer)
  }, [current])

  return (
    <>
      <div className="flex flex-col gap-6">{children}</div>
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[70] grid w-80 gap-2">
        {current
          .filter((toast) => !toast.hidden && toast.expiresAt > Date.now())
          .map((toast) => (
            <article key={`${toast.id}-${toast.status}`} className="pointer-events-auto rounded-lg border border-border bg-white p-3 shadow-lg">
              <p className="text-sm font-medium text-neutral-900">
                {toast.title} · {STATUS_LABEL[toast.status]}
              </p>
              <p className="mt-1 text-sm text-neutral-600">{toast.detail}</p>
              {toast.hashes[0] ? (
                <p className="mt-1 font-mono text-[11px] break-all text-neutral-500">
                  {toast.hashes.length === 1 ? toast.hashes[0] : `${toast.hashes[0]} +${toast.hashes.length - 1}`}
                </p>
              ) : null}
              {toast.retryable || toast.status === "rejected" || toast.status === "completed" || toast.status === "failed" ? (
                <div className="mt-2 flex gap-3 text-sm">
                  {toast.retryable ? (
                    <button type="button" onClick={() => retryProcess(toast.id)} className="underline">
                      Try again
                    </button>
                  ) : null}
                  {toast.status === "rejected" || toast.status === "completed" || toast.status === "failed" ? (
                    <button type="button" onClick={() => dismissProcessToast(toast.id)} className="underline">
                      Dismiss
                    </button>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
      </div>
    </>
  )
}

export { lastLedgerSequence, canonicalHash }
