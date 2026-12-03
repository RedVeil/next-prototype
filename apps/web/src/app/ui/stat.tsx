import type { ReactNode } from "react"
import { Card } from "./card"

const tones = {
  neutral: "text-neutral-900",
  positive: "text-emerald-700",
  negative: "text-red-700",
} as const

export function Stat({
  label,
  value,
  hint,
  hintSize = "xs",
  tone,
  size = "md",
  padding = "md",
  numeric = true,
  as = "section",
  className = "",
  children,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  hintSize?: "xs" | "sm"
  tone?: keyof typeof tones
  size?: "md" | "lg"
  padding?: "sm" | "md" | "tile"
  numeric?: boolean
  as?: "div" | "section"
  className?: string
  children?: ReactNode
}) {
  const valueClass = [
    "mt-2 font-semibold",
    size === "lg" ? "text-3xl" : "text-2xl tracking-tight",
    numeric ? "tabular-nums" : "",
    tone ? tones[tone] : "",
  ]
    .filter(Boolean)
    .join(" ")
  return (
    <Card as={as} padding={padding} className={className}>
      <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</p>
      <div className={valueClass}>{value}</div>
      {hint ? <p className={`mt-1 text-neutral-500 ${hintSize === "sm" ? "text-sm" : "text-xs"}`}>{hint}</p> : null}
      {children}
    </Card>
  )
}
