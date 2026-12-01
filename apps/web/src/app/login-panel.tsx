"use client"

import { useWallet, useWalletModal } from "@xrpl-commons/xrpl-connect-react"
import { useEffect, useState } from "react"
import { loginWithWallet } from "./portal/actions"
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

export function LoginPanel() {
  const { account, disconnect } = useWallet()
  const { open, ready } = useWalletModal()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const address = account?.address ?? ""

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
    void loginWithWallet(address).then(
      (result) => {
        if (cancelled) return
        if (result?.error) setError(result.error)
        setPending(false)
      },
      (caught: unknown) => {
        if (isRedirect(caught) || cancelled) return
        setError(caught instanceof Error ? caught.message : "The account could not be checked.")
        setPending(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [address, disconnect])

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
          disabled={!ready || pending || Boolean(address)}
          onClick={() => {
            clearWalletSignedOut()
            void open()
          }}
          className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {pending ? "Checking" : "Connect with an XRPL wallet"}
        </button>
      </div>
    </main>
  )
}
