import type { SubmittableTransaction } from "xrpl"
import type { WalletSignPayload } from "@/auction/verify"
import { openXamanSignWindow } from "@/app/portal/xaman-window"

export type WalletSignature = {
  hash?: string
  tx_blob?: string
  signature?: string
  signerAddress?: string
  tx_json?: unknown
}

function withoutSignerFields<T extends object>(transaction: T): T {
  const copy = { ...transaction }
  delete (copy as { SigningPubKey?: unknown }).SigningPubKey
  delete (copy as { Signers?: unknown }).Signers
  return copy
}

export function walletSignPayload(signed: WalletSignature): WalletSignPayload {
  return {
    hash: signed.hash,
    tx_blob: signed.tx_blob,
    signature: signed.signature,
    signerAddress: signed.signerAddress,
    tx_json:
      signed.tx_json && typeof signed.tx_json === "object" && !Array.isArray(signed.tx_json)
        ? (signed.tx_json as Record<string, unknown>)
        : undefined,
  }
}

export function signAccount<TSigned>(
  sign: (transaction: SubmittableTransaction) => Promise<TSigned>,
  transaction: object,
): Promise<TSigned> {
  return sign(withoutSignerFields(transaction) as SubmittableTransaction)
}

function forceNetworkName(networkId: string | undefined) {
  if (networkId === "testnet") return "TESTNET"
  if (networkId === "devnet") return "DEVNET"
  if (networkId === "mainnet") return "MAINNET"
  return undefined
}

function jwtFromJson(raw: string | null) {
  if (!raw) return ""
  try {
    const parsed = JSON.parse(raw) as { jwt?: string }
    if (typeof parsed.jwt === "string" && parsed.jwt.split(".").length === 3) return parsed.jwt
  } catch {
    if (raw.split(".").length === 3) return raw
  }
  return ""
}

// xrpl-connect stores the live session at xrpl-connect:xaman:session:<apiKey>.
// Stock Xumm PKCE/SDK keys are only fallbacks.
function xamanJwt() {
  if (typeof localStorage === "undefined") return ""
  const prefix = "xrpl-connect:xaman:session:"
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key?.startsWith(prefix) || key.endsWith(":ignored")) continue
    const jwt = jwtFromJson(localStorage.getItem(key))
    if (!jwt) continue
    try {
      const ignored = JSON.parse(localStorage.getItem(`${key}:ignored`) || "null") as { jwt?: string } | null
      if (ignored?.jwt === jwt) continue
    } catch {
      // keep the session jwt
    }
    return jwt
  }
  const pkce = jwtFromJson(localStorage.getItem("XummPkceJwt"))
  if (pkce) return pkce
  const sdk = localStorage.getItem("XummSdkJwt")
  if (!sdk) return ""
  try {
    const parts = sdk.split(":")
    if (parts.length >= 2) {
      const parsed = JSON.parse(parts.slice(1).join(":")) as { jwt?: string }
      if (typeof parsed.jwt === "string" && parsed.jwt.split(".").length === 3) return parsed.jwt
    }
  } catch {
    // fall through
  }
  return sdk.split(".").length === 3 ? sdk : ""
}

// Bids authorize a seller-owned Batch. Xaman Batch co-sign uses options.signer =
// the investor's own account (BatchSigner). Needs Xaman 5.4.0+ for BatchV1_1 co-signatures.
export async function signBatchAuthorization(
  batch: object,
  batchAccount: string,
  walletAccount: string,
  networkId?: string,
): Promise<WalletSignature> {
  const jwt = xamanJwt()
  if (!jwt) throw new Error("Xaman is connected, but its signing session was not found. Log out and connect again.")
  if (!batchAccount) throw new Error("The investor account is missing.")
  if (!walletAccount) throw new Error("Connect the signer wallet before signing the bid.")

  const { Xumm } = await import("xumm")
  const xumm = new Xumm(jwt)
  await xumm.environment.ready
  if (!xumm.payload) throw new Error("Xaman payload signing is not available.")

  const txjson = JSON.parse(JSON.stringify(batch)) as Record<string, unknown>
  delete txjson.SigningPubKey
  delete txjson.Signers
  delete txjson.BatchSigners
  if (txjson.TicketSequence != null && (txjson.Sequence == null || txjson.Sequence === "")) {
    txjson.Sequence = 0
  }

  const forceNetwork = forceNetworkName(networkId)
  let created
  try {
    created = await xumm.payload.create({
      txjson,
      options: {
        submit: false,
        signer: batchAccount,
        ...(forceNetwork ? { force_network: forceNetwork } : {}),
      },
      custom_meta: {
        instruction: `Authorize this bid from ${batchAccount}.`,
      },
    } as unknown as Parameters<NonNullable<typeof xumm.payload>["create"]>[0])
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Xaman rejected the bid signing request."
    throw new Error(`${detail} Xaman 5.4.0 or newer is required to co-sign a Batch.`)
  }
  if (!created?.uuid || !created.next?.always) {
    throw new Error("Xaman rejected the bid signing request. Use Xaman 5.4.0 or newer.")
  }

  openXamanSignWindow(created.next.always)

  const subscription = await xumm.payload.subscribe(created.uuid, (event) => {
    if (event.data.signed === true) return "signed"
    if (event.data.signed === false) return "rejected"
    if (event.data.expired === true) return "expired"
  })
  const outcome = await subscription.resolved
  if (outcome === "rejected") throw new Error("The wallet rejected the transaction.")
  if (outcome !== "signed") throw new Error("The bid signing request expired.")

  const resolved = await xumm.payload.get(created.uuid)
  if (!resolved?.meta.signed) throw new Error("Xaman did not return a signed bid.")
  const hex = resolved.response.hex
  const txid = resolved.response.txid
  if (typeof hex !== "string" || !hex) throw new Error("Xaman did not return a signed transaction blob.")
  if (typeof txid !== "string" || !txid) throw new Error("Xaman did not return a signed transaction hash.")

  let tx_json: unknown
  try {
    const { decode } = await import("xrpl")
    tx_json = decode(hex)
  } catch {
    tx_json = undefined
  }

  const signer =
    typeof resolved.response.signer === "string"
      ? resolved.response.signer
      : typeof resolved.response.account === "string"
        ? resolved.response.account
        : undefined
  return {
    hash: txid,
    tx_blob: hex,
    signerAddress: signer,
    tx_json,
  }
}
