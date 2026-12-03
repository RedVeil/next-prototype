"use client"

import { useEffect, type ReactNode } from "react"
import { CloseIcon } from "./icons"

const widths = {
  md: "max-w-md",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "6xl": "max-w-6xl",
} as const

export function Dialog({
  title,
  description,
  size = "md",
  wide = false,
  actions,
  label,
  overlay = "page",
  bodyClassName,
  onClose,
  children,
}: {
  title?: string
  description?: string
  size?: keyof typeof widths
  wide?: boolean
  actions?: ReactNode
  label?: string
  overlay?: "page" | "screen"
  bodyClassName?: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  const width = wide ? widths["2xl"] : widths[size]
  const overlayClass =
    overlay === "screen"
      ? "fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8"
      : "fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 px-4 py-10"
  const body = bodyClassName ?? (title ? "mt-4" : "")

  return (
    <div className={overlayClass} role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? "portal-dialog-title" : undefined}
        aria-label={title ? undefined : label}
        className={`w-full rounded-lg border border-border bg-white p-5 shadow-lg ${width}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={`flex gap-4 ${title ? "items-start justify-between" : "items-center justify-end"}`}>
          {title ? (
            <div className="min-w-0">
              <h2 id="portal-dialog-title" className="text-lg font-semibold tracking-tight">
                {title}
              </h2>
              {description ? <p className="mt-1 text-sm text-neutral-500">{description}</p> : null}
            </div>
          ) : null}
          <div className="flex shrink-0 items-center gap-4">
            {actions}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              aria-label="Close"
            >
              <CloseIcon />
            </button>
          </div>
        </div>
        {body ? <div className={body}>{children}</div> : children}
      </div>
    </div>
  )
}
