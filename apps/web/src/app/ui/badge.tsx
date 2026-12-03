import type { ReactNode } from "react"

const faces = {
  positive: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  danger: "bg-red-50 text-red-700",
  neutral: "bg-neutral-100 text-neutral-600",
} as const

export function Badge({ tone, children }: { tone: keyof typeof faces; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${faces[tone]}`}>{children}</span>
  )
}
