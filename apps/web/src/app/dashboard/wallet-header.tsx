"use client"

import { useWallet, useWalletModal } from "@xrpl-commons/xrpl-connect-react"
import Link from "next/link"
import { useEffect, useId, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
import { logoutWallet } from "../portal/actions"
import { clearWalletSignedOut, forgetStoredWallet, markWalletSignedOut } from "../sandbox/wallet-provider"

function shortAddress(address: string) {
  if (address.length <= 12) return address
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75">
      <circle cx="12" cy="8" r="3.25" />
      <path strokeLinecap="round" d="M5 19.25v-.5a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v.5" />
    </svg>
  )
}

function LogoutButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      role="menuitem"
      disabled={pending}
      className="block w-full px-3 py-2 text-left text-sm text-muted hover:bg-neutral-100 hover:text-foreground disabled:opacity-60"
    >
      {pending ? "Logging out" : "Log out"}
    </button>
  )
}

export function WalletHeader() {
  const { account, disconnect } = useWallet()
  const { open, ready } = useWalletModal()
  const address = account?.address ?? ""
  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const menuRoot = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    function onPointerDown(event: PointerEvent) {
      if (!menuRoot.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [menuOpen])

  if (!address) {
    return (
      <div className="flex items-center gap-3">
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
      </div>
    )
  }

  return (
    <div ref={menuRoot} className="relative">
      <button
        type="button"
        aria-label="Account"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen((current) => !current)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface text-muted hover:text-foreground"
      >
        <UserIcon />
      </button>
      {menuOpen ? (
        <div
          id={menuId}
          role="menu"
          className="absolute top-11 right-0 z-20 min-w-44 overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg"
        >
          <p className="border-b border-border px-3 py-2.5 font-mono text-sm">{shortAddress(address)}</p>
          <Link
            href="/dashboard/settings"
            role="menuitem"
            onClick={() => setMenuOpen(false)}
            className="block px-3 py-2 text-sm text-muted hover:bg-neutral-100 hover:text-foreground"
          >
            Settings
          </Link>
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
      ) : null}
    </div>
  )
}
