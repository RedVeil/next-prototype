"use server"

import { revalidatePath } from "next/cache"
import {
  declineInvitation,
  ignoreInvoice,
  loadInvestorBid,
  loadSellerAuction,
  openRound,
  prepareAccept,
  prepareBid,
  prepareClose,
  preparePull,
  recordClose,
  recordSetup,
  releaseBid,
  setAuctionDuration,
  finishPull,
  settleAcceptance,
  storeAcceptance,
  storePull,
  storeSignedBid,
} from "@/auction/domain"
import type { WalletSignPayload } from "@/auction/verify"
import { actingOrganisation } from "./role-session"

function refresh() {
  revalidatePath("/dashboard")
}

async function seller() {
  try {
    const acting = await actingOrganisation("seller")
    if (!acting) return { error: "Sign in as a seller." }
    return acting
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The database did not respond." }
  }
}

async function investor() {
  try {
    const acting = await actingOrganisation("investor")
    if (!acting) return { error: "Sign in as an investor." }
    return acting
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The database did not respond." }
  }
}

function signedIn(value: { error: string } | { organisationId: string; identityId: string }): value is {
  organisationId: string
  identityId: string
} {
  return "organisationId" in value
}

export async function saveAuctionDuration(_state: { error?: string; message?: string } | null, formData: FormData) {
  const current = await seller()
  if (!signedIn(current)) return current
  const hours = Number(formData.get("hours"))
  const result = await setAuctionDuration(current.organisationId, hours)
  if (!("error" in result)) refresh()
  return result
}

export type SellerAuction = NonNullable<Awaited<ReturnType<typeof loadSellerAuction>>>

export async function loadInvestorQuote(
  invitationId: string,
): Promise<{ error: string } | { bid: NonNullable<Awaited<ReturnType<typeof loadInvestorBid>>> }> {
  const current = await investor()
  if (!signedIn(current)) return current
  try {
    const bid = await loadInvestorBid(current.organisationId, invitationId)
    if (!bid) return { error: "That invitation could not be found." }
    return { bid }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The bid could not be loaded." }
  }
}

export async function loadSellerQuote(invoiceId: string): Promise<{ error: string } | { auction: SellerAuction }> {
  const current = await seller()
  if (!signedIn(current)) return current
  try {
    const auction = await loadSellerAuction(current.organisationId, invoiceId)
    if (!auction) return { error: "That invoice belongs to another seller." }
    return { auction }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The auction could not be loaded." }
  }
}

export async function startAuction(invoiceId: string) {
  const current = await seller()
  if (!signedIn(current)) return current
  const result = await openRound(current.organisationId, current.identityId, invoiceId)
  if (!("error" in result)) refresh()
  return result
}

export async function submitSetup(roundId: string, payloads: WalletSignPayload[]) {
  const current = await seller()
  if (!signedIn(current)) return current
  const result = await recordSetup(current.organisationId, current.identityId, roundId, payloads)
  if (!("error" in result)) refresh()
  return result
}

export async function startClose(roundId: string) {
  const current = await seller()
  if (!signedIn(current)) return current
  const result = await prepareClose(current.organisationId, current.identityId, roundId)
  if (!("error" in result)) refresh()
  return result
}

export async function submitClose(roundId: string, payloads: WalletSignPayload[]) {
  const current = await seller()
  if (!signedIn(current)) return current
  const result = await recordClose(current.organisationId, current.identityId, roundId, payloads)
  if (!("error" in result)) refresh()
  return result
}

export async function startAccept(roundId: string) {
  const current = await seller()
  if (!signedIn(current)) return current
  return prepareAccept(current.organisationId, current.identityId, roundId)
}

export async function submitAccept(roundId: string, offerId: string, payload: WalletSignPayload) {
  const current = await seller()
  if (!signedIn(current)) return current
  const result = await storeAcceptance(current.organisationId, current.identityId, roundId, offerId, payload)
  if (!("error" in result)) refresh()
  return result
}

export async function settleAccept(roundId: string) {
  const current = await seller()
  if (!signedIn(current)) return current
  const result = await settleAcceptance(current.organisationId, roundId)
  if (!("error" in result)) refresh()
  return result
}

export async function startBid(invitationId: string) {
  const current = await investor()
  if (!signedIn(current)) return current
  return prepareBid(current.organisationId, current.identityId, invitationId)
}

export async function cancelHold(ticketId: string) {
  const current = await investor()
  if (!signedIn(current)) return current
  return releaseBid(current.organisationId, ticketId)
}

export async function submitBid(invitationId: string, bid: WalletSignPayload | null) {
  const current = await investor()
  if (!signedIn(current)) return current
  const result = await storeSignedBid(current.organisationId, current.identityId, invitationId, bid)
  if (!("error" in result)) refresh()
  return result
}

export async function declineInvite(invitationId: string) {
  const current = await investor()
  if (!signedIn(current)) return current
  const result = await declineInvitation(current.organisationId, invitationId)
  if (!("error" in result)) refresh()
  return result
}

export async function ignoreInvite(invitationId: string) {
  const current = await investor()
  if (!signedIn(current)) return current
  const result = await ignoreInvoice(current.organisationId, invitationId)
  if (!("error" in result)) refresh()
  return result
}

export async function startPull(offerId: string) {
  const current = await investor()
  if (!signedIn(current)) return current
  return preparePull(current.organisationId, current.identityId, offerId)
}

export async function submitCancellation(offerId: string, payload: WalletSignPayload) {
  const current = await investor()
  if (!signedIn(current)) return current
  const result = await storePull(current.organisationId, current.identityId, offerId, payload)
  if (!("error" in result)) refresh()
  return result
}

export async function finishCancellation(offerId: string) {
  const current = await investor()
  if (!signedIn(current)) return current
  const result = await finishPull(current.organisationId, offerId)
  if (!("error" in result)) refresh()
  return result
}
