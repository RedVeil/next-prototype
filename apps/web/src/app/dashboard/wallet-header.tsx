"use client"

import { useWallet, useWalletModal } from "@xrpl-commons/xrpl-connect-react"
import { useFormStatus } from "react-dom"
import { logoutWallet } from "../portal/actions"
import { clearWalletSignedOut, forgetStoredWallet, markWalletSignedOut } from "../sandbox/wallet-provider"

function shortAddress(address: string) {
  if (address.length <= 12) return address
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function LogoutButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg px-3 py-2 text-sm text-muted hover:text-foreground disabled:opacity-60"
    >
      Log out
    </button>
  )
}

export function WalletHeader() {
  const { account, disconnect } = useWallet()
  const { open, ready } = useWalletModal()
  const address = account?.address ?? ""

  if (!address) {
    return (
      <button
        type="button"
        disabled={!ready}
        onClick={() => {
          clearWalletSignedOut()
          void open()
        }}
        className="rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background disabled:opacity-60"
      >
        Log in
      </button>
    )
  }

  return (
    <div className="flex items-center gap-3">
      <span className="font-mono text-sm">{shortAddress(address)}</span>
      <form
        action={async () => {
          try {
            markWalletSignedOut()
            try {
              await disconnect()
            } catch {
              // Teardown can fail after the session is already unusable.
            }
            forgetStoredWallet()
          } finally {
            await logoutWallet()
          }
        }}
      >
        <LogoutButton />
      </form>
    </div>
  )
}
