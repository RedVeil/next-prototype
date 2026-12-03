import type { SelectHTMLAttributes } from "react"
import { dropdownFace } from "./dropdown"

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${dropdownFace} ${className}`} {...props} />
}
