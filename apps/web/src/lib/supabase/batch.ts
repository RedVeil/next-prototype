type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

// PostgREST caps every response (default 1000 rows) and silently truncates.
const PAGE_SIZE = 1000
// Each uuid adds ~40 bytes to the request URL; ~300 already fails, so stay well under.
const IN_CHUNK_SIZE = 100

// The query must have a stable order, or rows can repeat or go missing between pages.
export async function selectAll<T>(query: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const result = await query(from, from + PAGE_SIZE - 1)
    if (result.error) throw new Error(result.error.message)
    const page = result.data ?? []
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
}

// For `.in(column, ids)` filters: splits ids so the URL stays short and pages each chunk.
export async function selectIn<T>(ids: string[], query: (chunk: string[], from: number, to: number) => Page<T>): Promise<T[]> {
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += IN_CHUNK_SIZE) chunks.push(ids.slice(i, i + IN_CHUNK_SIZE))
  const results = await Promise.all(chunks.map((chunk) => selectAll((from, to) => query(chunk, from, to))))
  return results.flat()
}
