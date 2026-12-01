"use client"

import { WalletConnector, XrplConnectProvider } from "@xrpl-commons/xrpl-connect-react"
import { createAdapters, type WalletManagerOptions } from "xrpl-connect"
import { useEffect, useState, type ReactNode } from "react"
import { openXamanSignWindow } from "@/app/portal/xaman-window"

const signedOutKey = "antecipa-wallet-signed-out"

let adapters: WalletManagerOptions["adapters"] | null = null

export function markWalletSignedOut() {
  sessionStorage.setItem(signedOutKey, "1")
}

export function clearWalletSignedOut() {
  sessionStorage.removeItem(signedOutKey)
}

export function walletSignedOut() {
  if (typeof sessionStorage === "undefined") return false
  return sessionStorage.getItem(signedOutKey) === "1"
}

export function forgetStoredWallet() {
  const keys: string[] = []
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (key?.startsWith("xrpl-connect:")) keys.push(key)
  }
  for (const key of keys) localStorage.removeItem(key)
  localStorage.removeItem("XummPkceJwt")
  localStorage.removeItem("XummSdkJwt")
}

function walletConfig(
  network: "mainnet" | "testnet" | "devnet",
  xamanApiKey: string,
  walletConnectProjectId: string,
): WalletManagerOptions {
  if (!adapters) {
    adapters = createAdapters({
      xaman: { ...(xamanApiKey ? { apiKey: xamanApiKey } : {}), onQRCode: openXamanSignWindow },
      ...(walletConnectProjectId ? { walletconnect: { projectId: walletConnectProjectId } } : {}),
    })
  }
  return {
    adapters,
    network,
    // Sign-out leaves a tab flag. Restoring here would sign that wallet back in.
    autoConnect: !walletSignedOut(),
  }
}

// The connector is a custom element whose first client render does not match the server HTML.
function Connector() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return <WalletConnector theme="light" />
}

export function WalletProviders({
  network,
  xamanApiKey,
  walletConnectProjectId,
  children,
}: {
  network: "mainnet" | "testnet" | "devnet"
  xamanApiKey: string
  walletConnectProjectId: string
  children: ReactNode
}) {
  return (
    <XrplConnectProvider config={walletConfig(network, xamanApiKey, walletConnectProjectId)}>
      {children}
      <Connector />
    </XrplConnectProvider>
  )
}
