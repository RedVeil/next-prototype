import type { ReactNode } from "react"

export function Field({
  label,
  wide = false,
  weight = "regular",
  className = "",
  children,
}: {
  label: string
  wide?: boolean
  weight?: "regular" | "medium"
  className?: string
  children: ReactNode
}) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""} ${className}`.trim()}>
      <span className={`text-sm text-neutral-600 ${weight === "medium" ? "font-medium" : ""}`}>{label}</span>
      {children}
    </label>
  )
}
