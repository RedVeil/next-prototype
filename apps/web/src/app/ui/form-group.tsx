import type { ReactNode } from "react"

export function FormGroup({
  title,
  columns = true,
  children,
}: {
  title: string
  columns?: boolean
  children: ReactNode
}) {
  return (
    <section className="rounded-lg border border-border p-4">
      <h3 className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{title}</h3>
      <div className={`mt-3 grid gap-3 ${columns ? "sm:grid-cols-2" : ""}`}>{children}</div>
    </section>
  )
}
