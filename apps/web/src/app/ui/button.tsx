import type { ButtonHTMLAttributes } from "react"

const faces = {
  primary: "border border-transparent bg-neutral-900 text-white enabled:hover:bg-neutral-700",
  secondary: "border border-black bg-white text-neutral-900 enabled:hover:bg-neutral-100",
  quiet: "border border-border bg-white text-neutral-900",
} as const

const sizes = {
  xs: "h-8 px-3 text-sm",
  sm: "h-9 px-3 text-sm",
  narrow: "h-10 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  lg: "h-11 px-5 text-base",
} as const

export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof faces
  size?: keyof typeof sizes
  fullWidth?: boolean
}) {
  return (
    <button
      type={type}
      className={`box-border inline-flex items-center justify-center rounded-md font-medium disabled:opacity-60 ${sizes[size]} ${faces[variant]} ${fullWidth ? "w-full" : ""} ${className}`}
      {...props}
    />
  )
}
