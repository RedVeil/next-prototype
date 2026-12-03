import type { ReactNode } from "react"

export function Fact({
  label,
  value,
  strong = false,
  clip = false,
  wrap = false,
  nowrap = false,
  numeric = false,
  size = "inherit",
  ink = false,
  tip,
  className,
}: {
  label: string
  value: ReactNode
  strong?: boolean
  clip?: boolean
  wrap?: boolean
  nowrap?: boolean
  numeric?: boolean
  size?: "inherit" | "sm"
  ink?: boolean
  tip?: string
  className?: string
}) {
  const flow = wrap ? "break-words" : clip ? "truncate" : nowrap ? "whitespace-nowrap" : ""
  const valueClass = [
    "mt-1",
    flow,
    size === "sm" ? "text-sm" : "",
    numeric ? "tabular-nums" : "",
    strong ? "font-medium text-neutral-900" : ink ? "text-neutral-900" : "",
  ]
    .filter(Boolean)
    .join(" ")
  return (
    <div className={className} title={tip}>
      <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{label}</dt>
      <dd className={valueClass}>{value}</dd>
    </div>
  )
}
