import { Client, DisconnectedError, isValidClassicAddress, NotConnectedError, xrpToDrops } from "xrpl"
import { ledgerSocketUrl } from "@/ledger/socket"

export { ledgerSocketUrl }

const CONNECT_TIMEOUT_MS = 10_000

type LedgerHold = {
  client: Client | null
  connecting: Promise<Client> | null
}

// One socket for this Node process. Hot reload reuses the client stored here.
const hold: LedgerHold = ((globalThis as { __veilLedger?: LedgerHold }).__veilLedger ??= {
  client: null,
  connecting: null,
})

function lostConnection(error: unknown) {
  return error instanceof NotConnectedError || error instanceof DisconnectedError
}

function discard(failed: Client) {
  if (hold.client !== failed) return
  hold.client = null
  if (failed.isConnected()) void failed.disconnect()
}

async function openLedger() {
  const client = new Client(ledgerSocketUrl(), { connectionTimeout: CONNECT_TIMEOUT_MS })
  try {
    await client.connect()
  } catch (error) {
    if (client.isConnected()) void client.disconnect()
    throw error
  }
  hold.client = client
  return client
}

async function sharedClient() {
  if (hold.client?.isConnected()) return hold.client
  if (hold.client) discard(hold.client)
  if (!hold.connecting) {
    const pending = openLedger().finally(() => {
      if (hold.connecting === pending) hold.connecting = null
    })
    hold.connecting = pending
  }
  return hold.connecting
}

export async function withClient<T>(run: (client: Client) => Promise<T>) {
  const client = await sharedClient()
  try {
    return await run(client)
  } catch (error) {
    if (lostConnection(error)) discard(client)
    throw error
  }
}

function isMissingAccount(error: unknown) {
  if (!error || typeof error !== "object") return false
  if ("data" in error && error.data && typeof error.data === "object" && "error" in error.data) {
    return error.data.error === "actNotFound"
  }
  return error instanceof Error && error.message.includes("actNotFound")
}

function reserveDropsForOwners(baseXrp: number, incrementXrp: number, ownerCount: number) {
  // Summing these XRP amounts in binary floats leaves a remainder past six decimals.
  return BigInt(xrpToDrops((baseXrp + incrementXrp * ownerCount).toFixed(6)))
}

function formatDrops(drops: bigint) {
  const scale = BigInt(1000000)
  const xrp = drops / scale
  const fraction = (drops % scale).toString().padStart(6, "0").replace(/0+$/, "")
  return fraction ? `${xrp}.${fraction}` : xrp.toString()
}

async function accountExists(client: Client, address: string) {
  try {
    const info = await client.request({
      command: "account_info",
      account: address,
      ledger_index: "validated",
    })
    return info.result.account_data
  } catch (error) {
    if (isMissingAccount(error)) return null
    throw error
  }
}

export async function reservedXrp(addresses: string[]) {
  const unique = [...new Set(addresses.filter((address) => isValidClassicAddress(address)))]
  const reserves = new Map<string, { reserved: string; free: string } | null>()
  if (unique.length === 0) return reserves
  return withClient(async (client) => {
    const info = await client.request({ command: "server_info" })
    const ledger = info.result.info.validated_ledger
    if (!ledger) throw new Error("The ledger did not report its reserve.")
    for (const address of unique) {
      const account = await accountExists(client, address)
      if (!account) {
        reserves.set(address, null)
        continue
      }
      const required = reserveDropsForOwners(ledger.reserve_base_xrp, ledger.reserve_inc_xrp, Number(account.OwnerCount ?? 0))
      const held = BigInt(account.Balance)
      const reserved = held < required ? held : required
      const free = held > required ? held - required : BigInt(0)
      reserves.set(address, { reserved: formatDrops(reserved), free: formatDrops(free) })
    }
    return reserves
  })
}
