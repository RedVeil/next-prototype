"use client"

import { useSigner, useWallet, useWalletModal } from "@xrpl-commons/xrpl-connect-react"
import { isWalletError, WalletErrorCode } from "xrpl-connect"
import { useState } from "react"
import Link from "next/link"
import { signAccount, walletSignPayload } from "@/ledger/xaman-sign"
import { beginSignIn, signupWithWallet } from "../portal/actions"
import { clearWalletSignedOut } from "../sandbox/wallet-provider"

function isRedirect(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT")
  )
}

export function SignupPanel() {
  const { account } = useWallet()
  const { open, ready } = useWalletModal()
  const { sign } = useSigner()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const address = account?.address ?? ""

  async function createAccount() {
    if (!address) {
      clearWalletSignedOut()
      await open()
      return
    }
    setPending(true)
    setError(null)
    try {
      const started = await beginSignIn(address)
      if ("error" in started) {
        setError(started.error)
        return
      }
      const signed = walletSignPayload(await signAccount(sign, started.transaction))
      const result = await signupWithWallet(address, signed)
      if (result?.error) setError(result.error)
    } catch (caught) {
      if (isRedirect(caught)) return
      if (isWalletError(caught) && caught.code === WalletErrorCode.SIGN_REJECTED) {
        setError("The wallet rejected the transaction.")
        return
      }
      setError(caught instanceof Error ? caught.message : "The account could not be created.")
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="grid w-full max-w-md gap-4 rounded-2xl border border-border bg-surface p-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign up</h1>
          <p className="mt-2 text-sm text-muted">
            Connect with Xaman. That address becomes this organisation&apos;s account.
          </p>
        </div>
        {address ? (
          <p className="text-sm text-muted">
            Connected <span className="font-mono text-xs break-all text-foreground">{address}</span>
          </p>
        ) : null}
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <button
          type="button"
          disabled={!ready || pending}
          onClick={() => void createAccount()}
          className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {pending ? "Creating" : address ? "Create account" : "Connect with Xaman"}
        </button>
        <Link href="/login" className="text-sm text-muted underline">
          Back to log in
        </Link>
      </div>
    </main>
  )
}
