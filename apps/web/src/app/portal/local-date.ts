"use client"

import { useEffect, useState } from "react"

function localDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

export function useLocalDate() {
  const [today, setToday] = useState(() => localDate(new Date()))
  useEffect(() => {
    let timer = 0
    const sync = () => {
      window.clearTimeout(timer)
      const now = new Date()
      const next = localDate(now)
      setToday((current) => (current === next ? current : next))
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = window.setTimeout(sync, midnight.getTime() - now.getTime() + 250)
    }
    sync()
    const onVisible = () => {
      if (document.visibilityState === "visible") sync()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])
  return today
}
