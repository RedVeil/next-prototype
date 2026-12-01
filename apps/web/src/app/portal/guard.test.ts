import assert from "node:assert/strict"
import { adminCookieValid, adminCookieValue, adminPasswordMatches, clientOriginAllowed } from "./guard"

function originCheck() {
  assert.equal(clientOriginAllowed(null, "localhost:3000"), false)
  assert.equal(clientOriginAllowed("http://localhost:3000", null), false)
  assert.equal(clientOriginAllowed("http://localhost:3000", "localhost:3000"), true)
  assert.equal(clientOriginAllowed("https://app.example", "app.example"), true)
  assert.equal(clientOriginAllowed("https://evil.example", "app.example"), false)
  assert.equal(clientOriginAllowed("not a url", "app.example"), false)
}

function adminCheck() {
  const previous = process.env.ADMIN_PASSWORD
  process.env.ADMIN_PASSWORD = "correct-horse"
  try {
    assert.equal(adminPasswordMatches("correct-horse"), true)
    assert.equal(adminPasswordMatches("wrong"), false)
    assert.equal(adminPasswordMatches(""), false)
    const token = adminCookieValue(1_000)
    assert.ok(token)
    assert.equal(adminCookieValid(token, 1_000), true)
    assert.equal(adminCookieValid(token, 1_000 + 12 * 60 * 60 * 1000), false)
    assert.equal(adminCookieValid("1000.bad", 1_000), false)
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD
    else process.env.ADMIN_PASSWORD = previous
  }
}

originCheck()
adminCheck()
console.log("origin check ok")
