import assert from "node:assert/strict"
import { formatDaysUntil, formatInvoiceDuration } from "./format"

function durationCheck() {
  assert.equal(formatDaysUntil(null), "—")
  assert.equal(formatDaysUntil(0), "today")
  assert.equal(formatDaysUntil(1), "+1d")
  assert.equal(formatDaysUntil(17), "+17d")
  assert.equal(formatDaysUntil(-1), "−1d")
  assert.equal(formatDaysUntil(-15), "−15d")
  assert.equal(formatDaysUntil(1200), "+1,200d")

  const open = formatInvoiceDuration({
    today: "2026-06-01",
    issued: "2026-05-01",
    due: "2026-06-18",
    repaid: false,
    repaidOn: null,
  })
  assert.deepEqual(open, { text: "+17d", tone: "open", title: "Due in 17 days" })

  const dueToday = formatInvoiceDuration({
    today: "2026-06-01",
    issued: "2026-05-01",
    due: "2026-06-01",
    repaid: false,
    repaidOn: null,
  })
  assert.deepEqual(dueToday, { text: "today", tone: "open", title: "Due in 0 days" })

  const overdue = formatInvoiceDuration({
    today: "2026-06-04",
    issued: "2026-05-01",
    due: "2026-06-01",
    repaid: false,
    repaidOn: null,
  })
  assert.deepEqual(overdue, { text: "−3d", tone: "overdue", title: "3 days overdue" })

  const overdueOne = formatInvoiceDuration({
    today: "2026-06-02",
    issued: "2026-05-01",
    due: "2026-06-01",
    repaid: false,
    repaidOn: null,
  })
  assert.deepEqual(overdueOne, { text: "−1d", tone: "overdue", title: "1 day overdue" })

  const dueTomorrow = formatInvoiceDuration({
    today: "2026-06-01",
    issued: "2026-05-01",
    due: "2026-06-02",
    repaid: false,
    repaidOn: null,
  })
  assert.deepEqual(dueTomorrow, { text: "+1d", tone: "open", title: "Due in 1 day" })

  const paid = formatInvoiceDuration({
    today: "2026-06-20",
    issued: "2026-06-01",
    due: "2026-07-01",
    repaid: true,
    repaidOn: "2026-06-13",
  })
  assert.deepEqual(paid, { text: "12d", tone: "paid", title: "Paid in 12 days" })

  const paidOne = formatInvoiceDuration({
    today: "2026-06-20",
    issued: "2026-06-01",
    due: "2026-07-01",
    repaid: true,
    repaidOn: "2026-06-02",
  })
  assert.deepEqual(paidOne, { text: "1d", tone: "paid", title: "Paid in 1 day" })

  const sameDay = formatInvoiceDuration({
    today: "2026-06-20",
    issued: "2026-06-01",
    due: "2026-07-01",
    repaid: true,
    repaidOn: "2026-06-01",
  })
  assert.deepEqual(sameDay, { text: "0d", tone: "paid", title: "Paid in 0 days" })

  const missing = formatInvoiceDuration({
    today: "2026-06-20",
    issued: "2026-06-01",
    due: "2026-07-01",
    repaid: true,
    repaidOn: null,
  })
  assert.deepEqual(missing, { text: "—", tone: "empty", title: "" })
}

durationCheck()
console.log("format duration ok")
