import type { Metadata } from "next"
import { LoginPanel } from "../login-panel"

export const metadata: Metadata = {
  title: "Log in",
  description: "Sign in with Xaman",
}

export default function LoginPage() {
  return <LoginPanel />
}
