import assert from "node:assert/strict"
import { deriveAddress, deriveKeypair, generateSeed, sign } from "ripple-keypairs"
import { encodeForMultisigning, encodeForSigning, encodeForSigningBatch } from "ripple-binary-codec"
import { encode, GlobalFlags, MPTokenIssuanceCreateFlags } from "xrpl"
import { RLUSD_CURRENCY, RLUSD_ISSUER } from "../ledger/rlusd"
import {
  AUCTION_ISSUANCE_FLAGS,
  buildBidOffer,
  buildCloseTransactions,
  buildSetupTransactions,
  buildTransferBatch,
  innerPaymentKinds,
  rippleTime,
} from "./tx"
import {
  bidIsFunded,
  chooseNextBid,
  chosenBid,
  compareBids,
  discountCents,
  proceedsCentsFromRlusd,
  quoteInvoice,
  rankBids,
  rlusdCentsFromProceeds,
} from "./price"
import { payloadHash, verifyBatchAuthorization, verifyWalletSignature } from "./verify"

process.env.XRPL_SOURCE_TAG = "1"

function halfUpDiscount() {
  assert.equal(discountCents(100_000, 0.12, 30), 986)
  assert.equal(discountCents(1, 0.5, 365), 1)
  const priced = quoteInvoice({ face: 1000, apr: 0.12, days: 30, rate: 0.2, currency: "BRL" })
  assert.equal(priced.discountCents, 986)
  assert.equal(priced.proceedsCents, 100_000 - 986)
  assert.equal(priced.rlusdCents, rlusdCentsFromProceeds(priced.proceedsCents, 0.2))
  assert.equal(priced.rlusdText, "198.03")
}

function chosenAmount() {
  const base = { face: 1000, apr: 0.12, days: 30, rate: 0.2, currency: "BRL" }
  const empty = chosenBid({ ...base, rlusd: null })
  assert.equal("error" in empty && empty.error, "Enter an RLUSD amount.")
  assert.deepEqual(chosenBid(base), quoteInvoice(base))
  const above = chosenBid({ ...base, rlusd: 200.01 })
  assert.equal("error" in above && above.error, "The bid is larger than the invoice face value.")
  const edited = chosenBid({ ...base, rlusd: 100 })
  assert.equal("error" in edited, false)
  if ("error" in edited) return
  assert.equal(edited.rlusdCents, 10_000)
  assert.equal(edited.proceedsCents, proceedsCentsFromRlusd(10_000, 0.2, "BRL"))
  assert.equal(edited.proceedsCents, 50_000)
}

function ranking() {
  const bids = [
    { id: "b", rlusdCents: 1000, signedAt: "2026-11-16T12:00:00.000Z" },
    { id: "c", rlusdCents: 1000, signedAt: "2026-11-16T11:00:00.000Z" },
    { id: "a", rlusdCents: 1000, signedAt: "2026-11-16T11:00:00.000Z" },
    { id: "d", rlusdCents: 900, signedAt: "2026-11-16T10:00:00.000Z" },
  ]
  assert.deepEqual(
    rankBids(bids).map((bid) => bid.id),
    ["a", "c", "b", "d"],
  )
  assert.equal(compareBids(bids[2], bids[1]) < 0, true)
  const funded = chooseNextBid(
    bids.map((bid) => ({ ...bid, investorId: bid.id })),
    new Set(["a"]),
    (bid) => bidIsFunded({ bidCents: bid.rlusdCents, balanceCents: 1000, otherSignedCents: bid.id === "c" ? 1000 : 0 }),
  )
  assert.equal(funded?.id, "b")
}

function signatures() {
  const keys = deriveKeypair(generateSeed())
  const wallet = deriveKeypair(generateSeed())
  const signerAddress = deriveAddress(wallet.publicKey)
  const multisigAddress = deriveAddress(keys.publicKey)
  const unsigned = {
    TransactionType: "AccountSet",
    Account: multisigAddress,
    Sequence: 8,
    Fee: "12",
    LastLedgerSequence: 90,
    SigningPubKey: "",
  }
  const message = encodeForMultisigning(
    { TransactionType: "AccountSet", Account: multisigAddress, Sequence: 8, Fee: "12", LastLedgerSequence: 90, SigningPubKey: "" },
    signerAddress,
  )
  const signature = sign(message, wallet.privateKey)
  const signed = {
    ...unsigned,
    Signers: [{ Signer: { Account: signerAddress, SigningPubKey: wallet.publicKey, TxnSignature: signature } }],
  }
  const blob = encode(signed as never)
  const verified = verifyWalletSignature(
    { tx_blob: blob },
    { account: multisigAddress, signer: signerAddress, unsigned, lastLedger: 90 },
  )
  assert.equal(verified.signer, signerAddress)
  assert.throws(
    () =>
      verifyWalletSignature(
        { tx_blob: blob },
        { account: multisigAddress, signer: signerAddress, unsigned, lastLedger: 91 },
      ),
    /last ledger/,
  )

  const batchSignature = sign(
    encodeForSigningBatch({
      account: multisigAddress,
      sequence: 7,
      flags: 65536,
      txIDs: ["A".repeat(64)],
      batchAccount: multisigAddress,
      signerAccount: signerAddress,
    }),
    wallet.privateKey,
  )
  const authorization = verifyBatchAuthorization(
    { signature: batchSignature, signerAddress, tx_json: { SigningPubKey: wallet.publicKey } },
    {
      outerAccount: multisigAddress,
      outerSequence: 7,
      flags: 65536,
      txIDs: ["A".repeat(64)],
      batchAccount: multisigAddress,
      signer: signerAddress,
    },
  )
  assert.equal(authorization.signature, batchSignature)

  const ownKey = deriveKeypair(generateSeed())
  const ownAccount = deriveAddress(ownKey.publicKey)
  const ownUnsigned = {
    TransactionType: "AccountSet",
    Account: ownAccount,
    Sequence: 4,
    Fee: "12",
    LastLedgerSequence: 40,
  }
  const ownMessage = encodeForSigning({ ...ownUnsigned, SigningPubKey: ownKey.publicKey })
  const ownSignature = sign(ownMessage, ownKey.privateKey)
  const ownVerified = verifyWalletSignature(
    { tx_blob: encode({ ...ownUnsigned, SigningPubKey: ownKey.publicKey, TxnSignature: ownSignature } as never) },
    { account: ownAccount, signer: ownAccount, unsigned: ownUnsigned, lastLedger: 40 },
  )
  assert.equal(ownVerified.signer, ownAccount)
  assert.throws(
    () =>
      verifyWalletSignature(
        { tx_blob: "" },
        { account: ownAccount, signer: ownAccount, unsigned: ownUnsigned, lastLedger: 40 },
      ),
    /signature is missing|could not be read|transaction/,
  )

  const ownBatchSignature = sign(
    encodeForSigningBatch({
      account: ownAccount,
      sequence: 3,
      flags: 65536,
      txIDs: ["B".repeat(64)],
      batchAccount: ownAccount,
    }),
    ownKey.privateKey,
  )
  const ownAuthorization = verifyBatchAuthorization(
    {
      signature: ownBatchSignature,
      signerAddress: ownAccount,
      tx_json: {
        SigningPubKey: ownKey.publicKey,
        BatchSigners: [
          {
            BatchSigner: {
              Account: ownAccount,
              SigningPubKey: ownKey.publicKey,
              TxnSignature: ownBatchSignature,
            },
          },
        ],
      },
    },
    {
      outerAccount: ownAccount,
      outerSequence: 3,
      flags: 65536,
      txIDs: ["B".repeat(64)],
      batchAccount: ownAccount,
      signer: ownAccount,
    },
  )
  assert.equal(ownAuthorization.signer, ownAccount)
  assert.equal(ownAuthorization.signature, ownBatchSignature)

  const legacyFlags = 65536
  const legacyIds = ["C".repeat(64)]
  const legacyMessage =
    "42434800" +
    legacyFlags.toString(16).padStart(8, "0") +
    legacyIds.length.toString(16).padStart(8, "0") +
    legacyIds[0]
  const legacySignature = sign(legacyMessage, ownKey.privateKey)
  assert.throws(
    () =>
      verifyBatchAuthorization(
        {
          signature: legacySignature,
          signerAddress: ownAccount,
          tx_json: {
            SigningPubKey: ownKey.publicKey,
            BatchSigners: [
              {
                BatchSigner: {
                  Account: ownAccount,
                  SigningPubKey: ownKey.publicKey,
                  TxnSignature: legacySignature,
                },
              },
            ],
          },
        },
        {
          outerAccount: ownAccount,
          outerSequence: 3,
          flags: legacyFlags,
          txIDs: legacyIds,
          batchAccount: ownAccount,
          signer: ownAccount,
        },
      ),
    /old batch format/,
  )
}

function standingOffers() {
  const deadline = Date.parse("2026-11-20T00:00:00.000Z")
  const expiration = rippleTime(deadline)
  assert.equal(expiration, Math.floor(deadline / 1000) - 946684800)

  const setup = buildSetupTransactions({
    seller: "rSeller",
    accountSequence: 10,
    needsTrust: false,
    reuseIssuance: false,
    unit: 12,
    lastLedger: 100,
  })
  assert.equal(setup.transactions.length, 1)
  assert.equal(setup.transactions[0].TransactionType, "Batch")
  assert.equal(setup.transactions[0].Sequence, 10)
  assert.equal(setup.transactions[0].Fee, "72")
  assert.equal(setup.sequences.innerTicket, 12)
  assert.equal(setup.sequences.preauthTicket, 13)
  assert.equal(setup.sequences.outerTicket, 14)
  assert.equal(setup.sequences.issuanceSequence, 15)
  const setupRaw = setup.transactions[0].RawTransactions as {
    RawTransaction: { TransactionType: string; Sequence?: number; TicketCount?: number; Flags?: number; Fee?: string }
  }[]
  assert.equal(setupRaw.length, 2)
  assert.equal(setupRaw[0].RawTransaction.TransactionType, "TicketCreate")
  assert.equal(setupRaw[0].RawTransaction.Sequence, 11)
  assert.equal(setupRaw[0].RawTransaction.TicketCount, 3)
  assert.equal(setupRaw[0].RawTransaction.Fee, "0")
  assert.equal(Number(setupRaw[0].RawTransaction.Flags) & GlobalFlags.tfInnerBatchTxn, GlobalFlags.tfInnerBatchTxn)
  assert.equal(setupRaw[1].RawTransaction.TransactionType, "MPTokenIssuanceCreate")
  assert.equal(setupRaw[1].RawTransaction.Sequence, 15)
  assert.equal(Number(setupRaw[1].RawTransaction.Flags) & AUCTION_ISSUANCE_FLAGS, AUCTION_ISSUANCE_FLAGS)
  assert.equal(Number(setupRaw[1].RawTransaction.Flags) & MPTokenIssuanceCreateFlags.tfMPTCanTransfer, 0)
  assert.equal(Number(setupRaw[1].RawTransaction.Flags) & MPTokenIssuanceCreateFlags.tfMPTCanTrade, 0)

  const withTrust = buildSetupTransactions({
    seller: "rSeller",
    accountSequence: 10,
    needsTrust: true,
    reuseIssuance: false,
    unit: 12,
    lastLedger: 100,
  })
  assert.equal(withTrust.transactions.length, 1)
  assert.equal(withTrust.transactions[0].TransactionType, "Batch")
  assert.equal(withTrust.transactions[0].Fee, "84")
  assert.equal(withTrust.sequences.trustSequence, 11)
  assert.equal(withTrust.sequences.ticketCreateSequence, 12)
  assert.equal(withTrust.sequences.issuanceSequence, 16)
  const trustRaw = withTrust.transactions[0].RawTransactions as {
    RawTransaction: { TransactionType: string; Sequence?: number }
  }[]
  assert.deepEqual(
    trustRaw.map((item) => item.RawTransaction.TransactionType),
    ["TrustSet", "TicketCreate", "MPTokenIssuanceCreate"],
  )
  assert.deepEqual(
    trustRaw.map((item) => item.RawTransaction.Sequence),
    [11, 12, 16],
  )
  const reuse = buildSetupTransactions({
    seller: "rSeller",
    accountSequence: 10,
    needsTrust: false,
    reuseIssuance: true,
    unit: 12,
    lastLedger: 100,
  })
  assert.equal(reuse.transactions.length, 1)
  assert.equal(reuse.transactions[0].TransactionType, "TicketCreate")
  assert.equal(reuse.transactions[0].Sequence, 10)
  assert.equal(reuse.transactions[0].Fee, "24")
  assert.equal(reuse.sequences.innerTicket, 11)

  const issuanceId = "A".repeat(48)
  const seller = deriveAddress(deriveKeypair(generateSeed()).publicKey)
  const investor = deriveAddress(deriveKeypair(generateSeed()).publicKey)
  const offer = buildBidOffer({
    investor,
    issuanceId,
    rlusd: 198.03,
    expiration,
    sequence: 4,
    fee: "12",
    lastLedger: 100,
  })
  assert.equal(offer.TransactionType, "OfferCreate")
  assert.equal(offer.Expiration, expiration)

  const batch = buildTransferBatch({
    seller,
    investor,
    issuanceId,
    rlusd: 198.03,
    outerTicket: 13,
    innerTicket: 11,
    preauthTicket: 12,
    sellerSequence: 20,
    investorSequence: 4,
    sellerPreauth: false,
    investorPreauth: false,
    authorize: false,
    lastLedger: 120,
    fee: "40",
  })
  assert.equal(batch.tx.TransactionType, "Batch")
  assert.equal(batch.tx.Sequence, 0)
  assert.equal(batch.tx.TicketSequence, 13)
  assert.equal(batch.tx.Flags, 65536)
  assert.equal(batch.investorSequence, 4)
  const payments = innerPaymentKinds(batch.tx)
  assert.equal(payments.mpt, true)
  assert.equal(payments.rlusd, true)
  const raw = batch.tx.RawTransactions as {
    RawTransaction: { TransactionType: string; Sequence?: number; TicketSequence?: number; Amount?: unknown }
  }[]
  assert.equal(raw.length, 2)
  assert.equal(raw[0].RawTransaction.TransactionType, "Payment")
  assert.equal(raw[0].RawTransaction.Sequence, 0)
  assert.equal(raw[0].RawTransaction.TicketSequence, 11)
  assert.deepEqual(raw[0].RawTransaction.Amount, { mpt_issuance_id: issuanceId, value: "1" })
  assert.equal(raw[1].RawTransaction.TransactionType, "Payment")
  assert.equal(raw[1].RawTransaction.Sequence, 4)
  assert.deepEqual(raw[1].RawTransaction.Amount, { currency: RLUSD_CURRENCY, issuer: RLUSD_ISSUER, value: "198.03" })
  const unsignedHash = payloadHash(batch.tx)
  assert.match(unsignedHash, /^[0-9A-F]{64}$/)
  assert.equal(payloadHash({ ...batch.tx, SigningPubKey: "", TxnSignature: "AA" }), unsignedHash)

  const closed = buildCloseTransactions({
    account: seller,
    sequence: 20,
    unit: 12,
    lastLedger: 200,
    ticketSequences: [11, 12, 13],
    issuanceId,
  })
  assert.equal(closed.length, 1)
  assert.equal(closed[0].TransactionType, "Batch")
  assert.equal(closed[0].Sequence, 20)
  assert.equal(closed[0].Flags, 65536)
  assert.equal(closed[0].Fee, "96")
  const closedRaw = closed[0].RawTransactions as {
    RawTransaction: { TransactionType: string; Sequence?: number; TicketSequence?: number; Fee?: string; MPTokenIssuanceID?: string }
  }[]
  assert.equal(closedRaw.length, 4)
  assert.equal(closedRaw[0].RawTransaction.TransactionType, "AccountSet")
  assert.equal(closedRaw[0].RawTransaction.Sequence, 0)
  assert.equal(closedRaw[0].RawTransaction.TicketSequence, 11)
  assert.equal(closedRaw[0].RawTransaction.Fee, "0")
  assert.equal(closedRaw[1].RawTransaction.TicketSequence, 12)
  assert.equal(closedRaw[2].RawTransaction.TicketSequence, 13)
  assert.equal(closedRaw[3].RawTransaction.TransactionType, "MPTokenIssuanceDestroy")
  assert.equal(closedRaw[3].RawTransaction.Sequence, 21)
  assert.equal(closedRaw[3].RawTransaction.MPTokenIssuanceID, issuanceId)

  const missingTicket = buildCloseTransactions({
    account: seller,
    sequence: 20,
    unit: 12,
    lastLedger: 200,
    ticketSequences: [11, 13],
    issuanceId,
  })
  const missingRaw = missingTicket[0].RawTransactions as {
    RawTransaction: { TicketSequence?: number; TransactionType: string }
  }[]
  assert.deepEqual(
    missingRaw.map((item) => item.RawTransaction.TicketSequence ?? item.RawTransaction.TransactionType),
    [11, 13, "MPTokenIssuanceDestroy"],
  )

  const ticketsOnly = buildCloseTransactions({
    account: seller,
    sequence: 20,
    unit: 12,
    lastLedger: 200,
    ticketSequences: [11],
    issuanceId: null,
  })
  assert.equal(ticketsOnly.length, 1)
  assert.equal(ticketsOnly[0].TransactionType, "AccountSet")
  assert.equal(ticketsOnly[0].TicketSequence, 11)
  assert.equal(ticketsOnly[0].Fee, "24")

  const tokenOnly = buildCloseTransactions({
    account: seller,
    sequence: 20,
    unit: 12,
    lastLedger: 200,
    ticketSequences: [],
    issuanceId,
  })
  assert.equal(tokenOnly.length, 1)
  assert.equal(tokenOnly[0].TransactionType, "MPTokenIssuanceDestroy")
  assert.equal(tokenOnly[0].Sequence, 20)
}

halfUpDiscount()
chosenAmount()
ranking()
signatures()
standingOffers()
console.log("auction rules ok")
