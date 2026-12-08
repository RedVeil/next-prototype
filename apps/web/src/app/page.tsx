import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = {
  description: "The first on-chain invoice market, built on the XRP Ledger. Coming soon.",
}

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-6 py-8">
      <header className="flex items-center justify-between">
        <p className="text-sm font-medium tracking-tight">Antecipa</p>
        <Link href="/login" className="text-sm text-muted underline">
          Log in
        </Link>
      </header>
      <section className="flex flex-1 flex-col justify-center py-16">
        <p className="text-xs font-medium tracking-[0.16em] text-muted uppercase">Coming soon</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          The first invoice market on-chain.
        </h1>
        <p className="mt-5 max-w-md text-lg leading-relaxed text-muted text-pretty">
          Built on the XRP Ledger.
        </p>
      </section>
    </main>
  )
}
