import assert from "node:assert/strict"
import {
  chatIdsFromMembers,
  closedMessage,
  declinedMessage,
  failedMessage,
  inviteMessage,
  lostMessage,
  offerMessage,
  soldSellerMessage,
  soldWinnerMessage,
  telegramTestMessage,
  validChatId,
  withdrawnMessage,
} from "./telegram"

function chatIds() {
  assert.equal(validChatId("123456"), true)
  assert.equal(validChatId("-1001234567890"), true)
  assert.equal(validChatId("12345678901234567890"), true)
  assert.equal(validChatId(""), false)
  assert.equal(validChatId("12.3"), false)
  assert.equal(validChatId("+123"), false)
  assert.equal(validChatId("123456789012345678901"), false)
  assert.equal(validChatId(" 123 "), false)

  const recipients = chatIdsFromMembers([
    { telegram_chat_id: "42", telegram_notifications: true },
    { telegram_chat_id: "42", telegram_notifications: true },
    { telegram_chat_id: "99", telegram_notifications: false },
    { telegram_chat_id: "nope", telegram_notifications: true },
    { telegram_chat_id: null, telegram_notifications: true },
    { telegram_chat_id: "", telegram_notifications: true },
  ])
  assert.deepEqual(recipients, ["42"])
}

function messages() {
  assert.equal(inviteMessage("NF-1", "Brazil paper"), "NF-1 matches Brazil paper. You are invited to bid.")
  assert.equal(offerMessage("NF-1", "198.03"), "New offer on NF-1: 198.03 RLUSD.")
  assert.equal(declinedMessage("NF-1", "North Fund"), "North Fund declined NF-1.")
  assert.equal(withdrawnMessage("NF-1"), "A bid on NF-1 was withdrawn.")
  assert.equal(lostMessage("NF-1"), "Your offer on NF-1 was not selected.")
  assert.equal(failedMessage("NF-1"), "The offer on NF-1 failed.")
  assert.equal(soldSellerMessage("NF-1"), "NF-1 sold.")
  assert.equal(soldWinnerMessage("NF-1"), "Your offer on NF-1 won.")
  assert.equal(closedMessage("NF-1"), "The auction for NF-1 closed.")
  assert.equal(telegramTestMessage, "Auction notifications are connected.")
}

chatIds()
messages()
console.log("telegram notices ok")
