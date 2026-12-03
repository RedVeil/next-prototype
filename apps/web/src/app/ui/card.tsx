import type { FormEventHandler, ReactNode } from "react"

const variants = {
  white: "rounded-lg border border-border bg-white",
  surface: "rounded-2xl border border-border bg-surface",
} as const

const pads = {
  none: "",
  sm: "p-4",
  md: "p-5",
  tile: "px-5 py-4",
  lg: "p-6",
} as const

export function Card({
  variant = "white",
  padding = "sm",
  as = "div",
  className = "",
  onSubmit,
  children,
}: {
  variant?: keyof typeof variants
  padding?: keyof typeof pads
  as?: "div" | "section" | "li" | "form" | "dl"
  className?: string
  onSubmit?: FormEventHandler<HTMLFormElement>
  children: ReactNode
}) {
  const classes = `${variants[variant]} ${pads[padding]} ${className}`.trim()
  if (as === "form") return <form className={classes} onSubmit={onSubmit}>{children}</form>
  if (as === "dl") return <dl className={classes}>{children}</dl>
  if (as === "section") return <section className={classes}>{children}</section>
  if (as === "li") return <li className={classes}>{children}</li>
  return <div className={classes}>{children}</div>
}
