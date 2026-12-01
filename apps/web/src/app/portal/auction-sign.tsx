"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useSigner, useWallet, useWalletModal } from "@xrpl-commons/xrpl-connect-react"
import { isWalletError, WalletErrorCode } from "xrpl-connect"
import { signAccount, signBatchAuthorization } from "@/ledger/xaman-sign"
import {
  declineInvite,
  finishCancellation,
  ignoreInvite,
  settleAccept,
  startAccept,
  startAuction,
  startBid,
  startClose,
  startPull,
  submitAccept,
  submitBid,
  submitCancellation,
  submitClose,
  submitSetup,
} from "./auction-actions"
import { canonicalHash, lastLedgerSequence, trackProcess, trackSigningProcess } from "./process-tracker"

function walletMessage(error: unknown) {
  if (isWalletError(error) && error.code === WalletErrorCode.SIGN_REJECTED) return "The wallet rejected the transaction."
  return error instanceof Error ? error.message : "The wallet could not sign."
}

function detailOf(value: object) {
  if ("error" in value && typeof value.error === "string") return value.error
  if ("message" in value && typeof value.message === "string") return value.message
  return ""
}

function toPayload(signed: { hash?: string; tx_blob?: string; signature?: string; signerAddress?: string; tx_json?: unknown }) {
  return {
    hash: signed.hash,
    tx_blob: signed.tx_blob,
    signature: signed.signature,
    signerAddress: signed.signerAddress,
    tx_json: signed.tx_json && typeof signed.tx_json === "object" ? (signed.tx_json as Record<string, unknown>) : undefined,
  }
}

function hashesOf(value: object) {
  if (!("hashes" in value) || !Array.isArray(value.hashes)) return []
  return value.hashes.filter((hash): hash is string => typeof hash === "string")
}

function lastLedgerOf(value: object) {
  if (!("lastLedger" in value)) return null
  return typeof value.lastLedger === "number" ? value.lastLedger : null
}

function watchOrFinish(
  title: string,
  result: object,
  settle: () => Promise<{ error?: string; message?: string; pending?: boolean }>,
  onDone?: () => void,
) {
  const hashes = hashesOf(result)
  if ("pending" in result && result.pending && hashes.length > 0) {
    trackProcess({
      title,
      detail: detailOf(result) || "Submitted. Watching the ledger.",
      hashes,
      lastLedger: lastLedgerOf(result),
      settle,
      onDone,
    })
    return detailOf(result) || "Submitted. Watching the ledger."
  }
  onDone?.()
  return detailOf(result)
}

const button = "h-10 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white disabled:opacity-60"
const quiet = "h-10 rounded-md border border-border px-4 text-sm font-medium disabled:opacity-60"

export function SetupSigner({
  invoiceId,
  roundId,
  pendingLedger,
  onChanged,
}: {
  invoiceId: string
  roundId: string | null
  pendingLedger: boolean
  onChanged?: () => void
}) {
  const { account } = useWallet()
  const { open, ready } = useWalletModal()
  const { sign } = useSigner()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState("")

  async function signSetup() {
    setPending(true)
    setDetail("")
    try {
      if (!account) {
        await open()
        return
      }
      if (pendingLedger && roundId) {
        const checked = await submitSetup(roundId, [])
        setDetail(watchOrFinish("Auction setup", checked, () => submitSetup(roundId, [])))
        router.refresh()
        onChanged?.()
        return
      }
      const opened = await startAuction(invoiceId)
      if ("error" in opened && typeof opened.error === "string") {
        setDetail(opened.error)
        return
      }
      if ("pending" in opened && opened.pending) {
        const pendingRoundId =
          "roundId" in opened && typeof opened.roundId === "string" ? opened.roundId : roundId
        if (!pendingRoundId) {
          setDetail(detailOf(opened) || "Setup is waiting for the ledger.")
          return
        }
        setDetail(watchOrFinish("Auction setup", opened, () => submitSetup(pendingRoundId, [])))
        router.refresh()
        onChanged?.()
        return
      }
      if (!("roundId" in opened) || typeof opened.roundId !== "string" || !("transactions" in opened) || !Array.isArray(opened.transactions)) {
        setDetail(detailOf(opened) || "The auction could not be prepared.")
        router.refresh()
        onChanged?.()
        return
      }
      const setupRoundId = opened.roundId
      const setupTransactions = opened.transactions
      trackSigningProcess({
        title: "Auction setup",
        sign: (async () => {
          const payloads = []
          for (const transaction of setupTransactions) {
            payloads.push(toPayload(await signAccount(sign, transaction as object)))
          }
          return payloads
        })(),
        afterSign: async (payloads) => {
          const saved = await submitSetup(setupRoundId, payloads)
          if ("error" in saved && saved.error) return { hashes: [], done: { error: saved.error } }
          const hashes =
            hashesOf(saved).length > 0
              ? hashesOf(saved)
              : payloads.map((payload) => canonicalHash(payload.hash ?? "")).filter((hash): hash is string => Boolean(hash))
          if ("pending" in saved && saved.pending) {
            return { hashes, lastLedger: lastLedgerOf(saved), detail: detailOf(saved) || "Setup signed. Watching the ledger." }
          }
          return { hashes, lastLedger: lastLedgerOf(saved), done: { message: detailOf(saved) || "Auction open." } }
        },
        settle: async () => submitSetup(setupRoundId, []),
      })
      setDetail("Signing setup. Progress is in the toast.")
      onChanged?.()
    } catch (error) {
      setDetail(walletMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-4">
      <button type="button" disabled={pending || !ready} onClick={() => void signSetup()} className={button}>
        {pending ? "Signing" : pendingLedger ? "Check the ledger" : "Sign setup"}
      </button>
      {detail ? <p className="mt-2 text-sm text-neutral-700">{detail}</p> : null}
    </div>
  )
}

export function CloseSigner({
  roundId,
  pendingLedger,
  onChanged,
}: {
  roundId: string
  pendingLedger: boolean
  onChanged?: () => void
}) {
  const { account } = useWallet()
  const { open, ready } = useWalletModal()
  const { sign } = useSigner()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState("")

  async function closeAuction() {
    setPending(true)
    setDetail("")
    try {
      if (!account) {
        await open()
        return
      }
      if (pendingLedger) {
        const checked = await submitClose(roundId, [])
        setDetail(watchOrFinish("Close auction", checked, () => submitClose(roundId, []), () => onChanged?.()))
        router.refresh()
        onChanged?.()
        return
      }
      const prepared = await startClose(roundId)
      if ("error" in prepared && typeof prepared.error === "string") {
        setDetail(prepared.error)
        return
      }
      if ("pending" in prepared && prepared.pending) {
        setDetail(watchOrFinish("Close auction", prepared, () => submitClose(roundId, []), () => onChanged?.()))
        router.refresh()
        onChanged?.()
        return
      }
      if (!("transactions" in prepared) || !Array.isArray(prepared.transactions) || prepared.transactions.length === 0) {
        setDetail(detailOf(prepared) || "The auction is closed.")
        router.refresh()
        onChanged?.()
        return
      }
      const transactions = prepared.transactions
      trackSigningProcess({
        title: "Close auction",
        sign: (async () => {
          const payloads = []
          for (const transaction of transactions) {
            payloads.push(toPayload(await signAccount(sign, transaction as object)))
          }
          return payloads
        })(),
        afterSign: async (payloads) => {
          const saved = await submitClose(roundId, payloads)
          if ("error" in saved && saved.error) return { hashes: [], done: { error: saved.error } }
          const hashes =
            hashesOf(saved).length > 0
              ? hashesOf(saved)
              : payloads.map((payload) => canonicalHash(payload.hash ?? "")).filter((hash): hash is string => Boolean(hash))
          if ("pending" in saved && saved.pending) {
            return { hashes, lastLedger: lastLedgerOf(saved), detail: detailOf(saved) || "Close signed. Watching the ledger." }
          }
          return { hashes, lastLedger: lastLedgerOf(saved), done: { message: detailOf(saved) || "The auction is closed." } }
        },
        settle: async () => submitClose(roundId, []),
        onDone: () => onChanged?.(),
      })
      setDetail("Signing the close. Progress is in the toast.")
      onChanged?.()
    } catch (error) {
      setDetail(walletMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-4">
      <button type="button" disabled={pending || !ready} onClick={() => void closeAuction()} className={button}>
        {pending ? "Signing" : pendingLedger ? "Check the ledger" : "Sign to close"}
      </button>
      {detail ? <p className="mt-2 text-sm text-neutral-700">{detail}</p> : null}
    </div>
  )
}

export function AcceptSigner({
  roundId,
  pendingLedger = false,
  onChanged,
}: {
  roundId: string
  pendingLedger?: boolean
  onChanged?: () => void
}) {
  const { account } = useWallet()
  const { open, ready } = useWalletModal()
  const { sign } = useSigner()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState("")

  async function accept() {
    setPending(true)
    setDetail("")
    try {
      if (!account) {
        await open()
        return
      }
      if (pendingLedger) {
        const checked = await settleAccept(roundId)
        setDetail(watchOrFinish("Accept bid", checked, () => settleAccept(roundId), () => onChanged?.()))
        router.refresh()
        onChanged?.()
        return
      }
      const prepared = await startAccept(roundId)
      if ("error" in prepared && typeof prepared.error === "string") {
        setDetail(prepared.error)
        return
      }
      if (!("transaction" in prepared) || !("offerId" in prepared) || typeof prepared.offerId !== "string") {
        setDetail(detailOf(prepared) || "The winning bid could not be prepared.")
        return
      }
      const offerId = prepared.offerId
      trackSigningProcess({
        title: "Accept bid",
        sign: signAccount(sign, prepared.transaction as object).then(toPayload),
        afterSign: async (payload) => {
          const saved = await submitAccept(roundId, offerId, payload)
          if ("error" in saved && saved.error) return { hashes: [], done: { error: saved.error } }
          const hashes =
            hashesOf(saved).length > 0
              ? hashesOf(saved)
              : [canonicalHash(payload.hash ?? "")].filter((hash): hash is string => Boolean(hash))
          return {
            hashes,
            lastLedger: lastLedgerOf(saved) ?? lastLedgerSequence(payload.tx_json),
            detail: detailOf(saved) || "Acceptance submitted.",
            done: "pending" in saved && saved.pending ? undefined : { message: detailOf(saved) },
          }
        },
        settle: async () => settleAccept(roundId),
        onDone: () => onChanged?.(),
      })
      setDetail("Signing acceptance. Progress is in the toast.")
      onChanged?.()
    } catch (error) {
      setDetail(walletMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-4">
      <button type="button" disabled={pending || !ready} onClick={() => void accept()} className={button}>
        {pending ? "Signing" : pendingLedger ? "Check the ledger" : account ? "Accept best bid" : "Connect wallet"}
      </button>
      {detail ? <p className="mt-2 text-sm text-neutral-700">{detail}</p> : null}
    </div>
  )
}

export function BidSigner({
  invitationId,
  canSign,
  offerId,
  onChanged,
}: {
  invitationId: string
  canSign: boolean
  offerId: string | null
  onChanged?: () => void
}) {
  const { account } = useWallet()
  const { open, ready } = useWalletModal()
  const { sign } = useSigner()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState("")

  async function signBid() {
    setPending(true)
    setDetail("")
    try {
      if (!account) {
        await open()
        return
      }
      const prepared = await startBid(invitationId)
      if ("error" in prepared && typeof prepared.error === "string") {
        setDetail(prepared.error)
        return
      }
      if (!("invitationId" in prepared) || typeof prepared.invitationId !== "string") {
        setDetail(detailOf(prepared) || "The bid could not be prepared.")
        return
      }
      if (!("batch" in prepared) || !prepared.batch) {
        setDetail(detailOf(prepared) || "The bid could not be prepared.")
        return
      }
      if (!("account" in prepared) || typeof prepared.account !== "string" || !prepared.account) {
        setDetail("The investor account is missing from the prepared bid.")
        return
      }
      const bidInvitationId = prepared.invitationId
      const investorAccount = prepared.account
      const network =
        "network" in prepared && (prepared.network === "testnet" || prepared.network === "devnet" || prepared.network === "mainnet")
          ? prepared.network
          : undefined
      trackSigningProcess({
        title: "Sign bid",
        sign: signBatchAuthorization(prepared.batch as object, investorAccount, account.address, network).then(toPayload),
        afterSign: async (payload) => {
          const saved = await submitBid(bidInvitationId, payload)
          if ("error" in saved && saved.error) return { hashes: [], done: { error: saved.error } }
          return {
            hashes: [],
            done: { message: detailOf(saved) || "Bid signed." },
          }
        },
        settle: async () => ({ message: "Bid signed." }),
      })
      setDetail("Signing bid. Progress is in the toast.")
      onChanged?.()
    } catch (error) {
      setDetail(walletMessage(error))
    } finally {
      setPending(false)
    }
  }

  async function respond(kind: "decline" | "ignore" | "pull") {
    setPending(true)
    setDetail("")
    try {
      if (kind === "pull") {
        if (!offerId) return
        if (!account) {
          await open()
          return
        }
        const prepared = await startPull(offerId)
        if ("error" in prepared && typeof prepared.error === "string") {
          setDetail(prepared.error)
          return
        }
        if (!("transaction" in prepared)) return
        const cancelOfferId = offerId
        trackSigningProcess({
          title: "Cancel bid",
          sign: signAccount(sign, prepared.transaction as object).then(toPayload),
          afterSign: async (payload) => {
            const saved = await submitCancellation(cancelOfferId, payload)
            if ("error" in saved && saved.error) return { hashes: [], done: { error: saved.error } }
            const hashes =
              hashesOf(saved).length > 0
                ? hashesOf(saved)
                : [canonicalHash(payload.hash ?? "")].filter((hash): hash is string => Boolean(hash))
            if ("pending" in saved && saved.pending) {
              return { hashes, lastLedger: lastLedgerOf(saved), detail: detailOf(saved) }
            }
            return { hashes, done: { message: detailOf(saved) || "Bid cancelled." } }
          },
          settle: async () => finishCancellation(cancelOfferId),
        })
        setDetail("Cancelling bid. Progress is in the toast.")
        onChanged?.()
        return
      }
      const saved = kind === "decline" ? await declineInvite(invitationId) : await ignoreInvite(invitationId)
      setDetail(detailOf(saved))
      router.refresh()
      onChanged?.()
    } catch (error) {
      setDetail(walletMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {canSign ? (
        <button type="button" disabled={pending || !ready} onClick={() => void signBid()} className={button}>
          {pending ? "Signing" : account ? "Sign bid" : "Connect wallet"}
        </button>
      ) : null}
      {offerId ? (
        <button type="button" disabled={pending || !ready} onClick={() => void respond("pull")} className={quiet}>
          Cancel bid
        </button>
      ) : (
        <>
          <button type="button" disabled={pending} onClick={() => void respond("decline")} className={quiet}>
            Decline
          </button>
          <button type="button" disabled={pending} onClick={() => void respond("ignore")} className={quiet}>
            Ignore
          </button>
        </>
      )}
      {detail ? <p className="w-full text-sm text-neutral-700">{detail}</p> : null}
    </div>
  )
}

export function AuctionCountdown({ deadline }: { deadline: string }) {
  const [label, setLabel] = useState("—")
  useEffect(() => {
    const tick = () => {
      const remaining = new Date(deadline).getTime() - Date.now()
      if (remaining <= 0) {
        setLabel("Ended")
        return
      }
      const hours = Math.floor(remaining / 3_600_000)
      const minutes = Math.floor((remaining % 3_600_000) / 60_000)
      setLabel(`${hours}h ${minutes}m`)
    }
    tick()
    const timer = setInterval(tick, 30_000)
    return () => clearInterval(timer)
  }, [deadline])
  return <p className="mt-2 text-3xl font-semibold tabular-nums">{label}</p>
}
