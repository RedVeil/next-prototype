import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import { WalletProviders } from "./sandbox/wallet-provider"
import "./globals.css"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: {
    default: "Antecipa",
    template: "%s · Antecipa",
  },
  description: "The first on-chain invoice market, built on the XRP Ledger.",
}

function walletNetwork(): "mainnet" | "testnet" | "devnet" {
  const network = process.env.XRPL_NETWORK
  if (network === "testnet" || network === "devnet") return network
  return "mainnet"
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <WalletProviders
          network={walletNetwork()}
          xamanApiKey={process.env.XUMM_API_KEY ?? ""}
        >
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </WalletProviders>
      </body>
    </html>
  )
}
