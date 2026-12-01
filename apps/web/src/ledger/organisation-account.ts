import { isValidClassicAddress } from "xrpl"
import type { createServiceClient } from "@/lib/supabase/service"

type Service = ReturnType<typeof createServiceClient>

export async function organisationWallet(supabase: Service, organisationId: string) {
  const { data, error } = await supabase
    .from("organisations")
    .select("xrpl_address")
    .eq("id", organisationId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const address = typeof data?.xrpl_address === "string" ? data.xrpl_address : ""
  if (!isValidClassicAddress(address)) throw new Error("This organisation has no wallet.")
  return address
}

export async function actingAccount(supabase: Service, organisationId: string, identityId: string) {
  const [account, identity] = await Promise.all([
    organisationWallet(supabase, organisationId),
    supabase.from("identities").select("xrpl_address").eq("id", identityId).maybeSingle(),
  ])
  if (identity.error) throw new Error(identity.error.message)
  const wallet = typeof identity.data?.xrpl_address === "string" ? identity.data.xrpl_address : ""
  if (!isValidClassicAddress(wallet)) throw new Error("Set an XRPL address on this user before signing.")
  if (wallet !== account) throw new Error("The connected wallet is not this organisation's account.")
  return { wallet, account }
}
