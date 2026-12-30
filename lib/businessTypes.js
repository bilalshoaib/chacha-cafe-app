export const VALID_BUSINESS_TYPES = ['cafe', 'burger']
export const VALID_DEAL_BUSINESS_TYPES = ['cafe', 'burger', 'combined']

export function normalizeBusinessType(input) {
  const s = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
  if (s === 'burger' || s === 'chacha-burger' || s === 'chacha_burger') return 'burger'
  if (s === 'cafe' || s === 'chacha-cafe' || s === 'chacha_cafe') return 'cafe'
  if (s === 'combined') return 'combined'
  return null
}

export function businessTypeLabel(type) {
  if (type === 'both') return 'Cafe & Burger'
  if (type === 'burger') return 'Chacha Burger'
  if (type === 'cafe') return 'Chacha Cafe'
  return type || '—'
}

/**
 * The counter a value names: 'cafe' and 'burger' with their old spellings, or
 * any other café's own brand slug. Null when it is neither.
 */
export function businessKey(input) {
  const known = normalizeBusinessType(input)
  if (known) return known
  const s = String(input ?? '').trim().toLowerCase()
  return /^[a-z0-9][a-z0-9-]{0,39}$/.test(s) ? s : null
}

function isSharedMenuItem(item) {
  return String(item?.businessType ?? '').trim().toLowerCase() === 'both'
}

export function itemBusinessType(item) {
  if (isSharedMenuItem(item)) return 'both'
  const explicit = businessKey(item?.businessType)
  if (explicit) return explicit
  const cat = String(item?.category ?? '').toLowerCase()
  if (cat === 'burger' || cat === 'burgers') return 'burger'
  return 'cafe'
}

export function itemMatchesBusiness(item, orderType) {
  const type = businessKey(orderType)
  if (!type) return false
  if (isSharedMenuItem(item)) return true
  return itemBusinessType(item) === type
}

export function dealBusinessType(deal, menuItems) {
  if (deal?.businessType === 'combined') return 'combined'
  const explicit = businessKey(deal?.businessType)
  if (explicit) return explicit
  const itemMap = new Map((menuItems || []).map((i) => [i.id, i]))
  const types = new Set()
  for (const inc of deal?.includes || []) {
    const item = itemMap.get(inc.itemId)
    if (item) types.add(itemBusinessType(item))
  }
  if (types.size === 1) return [...types][0]
  return 'cafe'
}

export function orderBusinessType(order) {
  if (order?.businessType === 'combined') return 'combined'
  return businessKey(order?.businessType) || 'combined'
}

/**
 * Decides which business an invoice belongs to, from the lines it contains.
 *
 * Checkout used to hardcode 'combined' on every invoice, which made the report
 * filters useless: matchesBusiness() deliberately shows a combined invoice
 * under both the Cafe and the Burger filter, so with everything marked
 * combined, filtering by either returned every invoice ever taken.
 *
 * 'both' lines are shared menu items that either business can sell, so they
 * never decide the answer on their own — an order of nothing but shared items
 * is a cafe order. Only a genuine mix of the two, or a combined deal, is
 * 'combined'.
 */
export function invoiceBusinessTypeForLines(lines) {
  const present = new Set()
  for (const line of lines ?? []) {
    const t = line?.lineBusinessType
    if (t === 'combined') return 'combined'
    if (t && t !== 'both') present.add(t)
  }
  if (present.size === 0) return 'cafe'
  if (present.size === 1) return [...present][0]
  return 'combined'
}

/**
 * The counter a new or edited record is filed under: one of the café's own
 * brand slugs, never a partner kitchen's. A café with one counter has nothing
 * to choose, so whatever was sent becomes that counter. Null when there are
 * several and the input names none of them.
 */
export function resolveCounter(input, brands) {
  const slugs = (brands ?? []).filter((b) => !b.partner).map((b) => b.slug)
  if (slugs.length <= 1) return slugs[0] ?? 'cafe'
  const raw = String(input ?? '').trim().toLowerCase()
  if (slugs.includes(raw)) return raw
  const known = normalizeBusinessType(raw)
  return slugs.includes(known) ? known : null
}

/** A menu item may also be sold by every counter. */
export function resolveItemCounter(input, brands, fallbackItem) {
  const counters = (brands ?? []).filter((b) => !b.partner)
  const empty = input === undefined || input === null || input === ''
  const raw = empty ? itemBusinessType(fallbackItem ?? {}) : String(input).trim().toLowerCase()
  if (raw === 'both' && counters.length !== 1) return 'both'
  return resolveCounter(raw, counters) ?? (empty ? counters[0].slug : null)
}

/**
 * Where a stored item or deal sits now. Rows written before a café named its
 * counters say 'cafe', which it may not have: those belong to its first.
 */
export function storedCounter(value, brands) {
  const counters = (brands ?? []).filter((b) => !b.partner)
  if (!counters.length || value === 'combined' || (value === 'both' && counters.length > 1)) return value
  return resolveCounter(value, counters) ?? counters[0].slug
}

/**
 * Each counter's share of a combined deal, as { slug: amount }. The shares are
 * of the café's own counters, at least two of them, and add up to the price.
 */
export function parseDealSplits(input, brands, price) {
  const slugs = (brands ?? []).filter((b) => !b.partner).map((b) => b.slug)
  if (slugs.length < 2) return { error: 'A combined deal needs two businesses.' }
  const splits = {}
  for (const slug of slugs) {
    const n = Number(input?.[slug] ?? 0)
    if (!Number.isFinite(n) || n < 0) return { error: 'Each portion must be a non-negative number.' }
    if (n > 0) splits[slug] = Math.round(n * 100) / 100
  }
  const amounts = Object.values(splits)
  if (amounts.length < 2) return { error: 'Give at least two businesses a portion.' }
  const total = amounts.reduce((a, b) => a + b, 0)
  if (Math.abs(total - price) > 0.01) return { error: 'The portions must add up to the bundle price.' }
  return { splits }
}
