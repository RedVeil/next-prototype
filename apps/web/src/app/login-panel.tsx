"use client"

import { useWallet, useWalletModal, useSigner } from "@xrpl-commons/xrpl-connect-react"
import { isWalletError, WalletErrorCode } from "xrpl-connect"
import { useEffect, useRef, useState } from "react"
import { signAccount, walletSignPayload } from "@/ledger/xaman-sign"
import { beginSignIn, loginWithWallet } from "./portal/actions"
import { clearWalletSignedOut, forgetStoredWallet, walletSignedOut } from "./sandbox/wallet-provider"

function isRedirect(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT")
  )
}

function signInMessage(error: unknown) {
  if (isWalletError(error) && error.code === WalletErrorCode.SIGN_REJECTED) return "The wallet rejected the transaction."
  return error instanceof Error ? error.message : "The account could not be checked."
}

export function LoginPanel() {
  const { account, disconnect } = useWallet()
  const { open, ready } = useWalletModal()
  const { sign } = useSigner()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const address = account?.address ?? ""
  const signRef = useRef(sign)
  signRef.current = sign

  useEffect(() => {
    if (!address) return
    if (walletSignedOut()) {
      forgetStoredWallet()
      void disconnect()
      return
    }
    let cancelled = false
    setPending(true)
    setError(null)
    void (async () => {
      try {
        const started = await beginSignIn(address)
        if (cancelled) return
        if ("error" in started) {
          setError(started.error)
          return
        }
        const signed = walletSignPayload(await signAccount(signRef.current, started.transaction))
        if (cancelled) return
        const result = await loginWithWallet(address, signed)
        if (cancelled) return
        if (result?.error) setError(result.error)
      } catch (caught: unknown) {
        if (isRedirect(caught) || cancelled) return
        setError(signInMessage(caught))
      } finally {
        if (!cancelled) setPending(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [address, attempt, disconnect])

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="grid w-full max-w-md gap-4 rounded-2xl border border-border bg-surface p-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Log in</h1>
          <p className="mt-2 text-sm text-muted">Connect with an XRPL wallet.</p>
        </div>
        {address ? (
          <p className="text-sm text-muted">
            Connected <span className="font-mono text-xs break-all text-foreground">{address}</span>
          </p>
        ) : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button
          type="button"
          disabled={!ready || pending || (Boolean(address) && !error)}
          onClick={() => {
            clearWalletSignedOut()
            if (address && error) {
              setAttempt((current) => current + 1)
              return
            }
            void open()
          }}
          className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {pending ? "Checking" : error ? "Try again" : "Connect with an XRPL wallet"}
        </button>
      </div>
    </main>
  )
}
