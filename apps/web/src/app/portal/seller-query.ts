export const SELLER_PAGE_SIZE = 50

export type SellerSale = "all" | "unsold" | "sold"
export type SellerOffer = "any" | "open" | "accepted" | "none"
export type SellerSort = "number" | "customer" | "goods" | "issued" | "duration" | "amount" | "sell" | "discount"
export type SellerDir = "asc" | "desc"

export type SellerQuery = {
  q: string
  sale: SellerSale
  offer: SellerOffer
  sort: SellerSort
  dir: SellerDir
  page: number
}

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "")
}

export function parseSellerQuery(query: Record<string, string | string[] | undefined>): SellerQuery {
  const sale = one(query.sale)
  const offer = one(query.offer)
  const sort = one(query.sort)
  const dir = one(query.dir)
  const page = Number(one(query.page))
  return {
    q: one(query.q).trim(),
    sale: sale === "unsold" || sale === "sold" ? sale : "all",
    offer: offer === "open" || offer === "accepted" || offer === "none" ? offer : "any",
    sort:
      sort === "number" ||
      sort === "customer" ||
      sort === "goods" ||
      sort === "amount" ||
      sort === "duration" ||
      sort === "sell" ||
      sort === "discount"
        ? sort
        : "issued",
    dir: dir === "asc" ? "asc" : "desc",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  }
}

export const blankSellerQuery: SellerQuery = {
  q: "",
  sale: "all",
  offer: "any",
  sort: "issued",
  dir: "desc",
  page: 1,
}

export function auctionPastDeadline(status: string | null, deadline: string | null, now = Date.now()) {
  if (status !== "open" || !deadline) return false
  return new Date(deadline).getTime() <= now
}

const OPEN_OFFER = new Set(["setup_pending", "open", "accepting", "submitted"])

export type SellerFilterRow = {
  documentId: string
  obligor: string
  issued: string
  dueDate: string
  faceValue: number
  unsold: boolean
  auctionStatus: string | null
  goods?: string
  offer?: number | null
  soldPrice?: number | null
}

export function sellerFiltersActive(query: SellerQuery) {
  return query.q !== "" || query.sale !== "all" || query.offer !== "any" || query.sort !== "issued" || query.dir !== "desc"
}

function sortValue(invoice: SellerFilterRow, field: SellerQuery["sort"]): string | number | null {
  if (field === "number") return invoice.documentId
  if (field === "customer") return invoice.obligor
  if (field === "goods") return invoice.goods ?? ""
  if (field === "amount") return invoice.faceValue
  if (field === "issued") return invoice.issued
  if (field === "sell") return invoice.unsold ? (invoice.offer ?? null) : (invoice.soldPrice ?? null)
  if (field === "discount") {
    const price = invoice.unsold ? (invoice.offer ?? null) : (invoice.soldPrice ?? null)
    if (price === null) return null
    return invoice.faceValue - price
  }
  // Day count follows the due date, so Duration uses that order.
  return invoice.dueDate
}

function compareSorted(left: string | number | null, right: string | number | null, dir: SellerDir) {
  if (left === null && right === null) return 0
  if (left === null) return 1
  if (right === null) return -1
  if (left === right) return 0
  const delta = left < right ? -1 : 1
  return dir === "desc" ? -delta : delta
}

function offerState(invoice: SellerFilterRow): Exclude<SellerOffer, "any"> {
  if (!invoice.unsold) return "accepted"
  if (invoice.auctionStatus && OPEN_OFFER.has(invoice.auctionStatus)) return "open"
  return "none"
}

export function sellerInvoiceMatches(invoice: SellerFilterRow, query: Pick<SellerQuery, "q" | "sale" | "offer">) {
  if (query.q) {
    const haystack = `${invoice.documentId} ${invoice.obligor}`.toLowerCase()
    if (!haystack.includes(query.q.toLowerCase())) return false
  }
  if (query.sale === "sold" && invoice.unsold) return false
  if (query.sale === "unsold" && !invoice.unsold) return false
  if (query.offer !== "any" && offerState(invoice) !== query.offer) return false
  return true
}

export function selectSellerInvoices<T extends SellerFilterRow>(invoices: T[], query: SellerQuery) {
  const filtered = invoices.filter((invoice) => sellerInvoiceMatches(invoice, query))
  const sorted = [...filtered].sort((left, right) =>
    compareSorted(sortValue(left, query.sort), sortValue(right, query.sort), query.dir),
  )
  const pageCount = Math.max(1, Math.ceil(sorted.length / SELLER_PAGE_SIZE))
  const page = Math.min(Math.max(query.page, 1), pageCount)
  const start = (page - 1) * SELLER_PAGE_SIZE
  return {
    rows: sorted.slice(start, start + SELLER_PAGE_SIZE),
    total: sorted.length,
    page,
    pageCount,
  }
}
