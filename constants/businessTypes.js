export const BUSINESS_TYPES = [
  {
    id: 'cafe',
    label: 'Chacha Cafe',
    shortLabel: 'Cafe',
    description: 'Pizzas, shawarmas, rolls, drinks & cafe menu',
  },
  {
    id: 'burger',
    label: 'Chacha Burger',
    shortLabel: 'Burger',
    description: 'Burgers, fries, wings & burger-side menu',
  },
]

export const MENU_ITEM_BUSINESS_OPTIONS = [
  ...BUSINESS_TYPES,
  { id: 'both', label: 'Both (Cafe & Burger)', shortLabel: 'Both' },
]

export const DEAL_BUSINESS_TYPE_OPTIONS = [
  ...BUSINESS_TYPES,
  { id: 'combined', label: 'Combined (Cafe + Burger)', shortLabel: 'Combined' },
]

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

export function isSharedMenuItem(item) {
  return String(item?.businessType ?? '').trim().toLowerCase() === 'both'
}

export function businessTypeLabel(type) {
  if (type === 'both') return 'Cafe & Burger'
  if (type === 'combined') return 'Combined (Cafe + Burger)'
  const t = normalizeBusinessType(type)
  if (t === 'burger') return 'Chacha Burger'
  if (t === 'cafe') return 'Chacha Cafe'
  return type || '—'
}

export function businessTypeShortLabel(type) {
  if (type === 'both') return 'Both'
  if (type === 'combined') return 'Combined'
  const t = normalizeBusinessType(type)
  if (t === 'burger') return 'Burger'
  if (t === 'cafe') return 'Cafe'
  return '—'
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

export function invoiceBusinessType(invoice) {
  const known = normalizeBusinessType(invoice?.businessType)
  if (known) return known
  // A partner kitchen's sale carries the partner's slug (lib/partners.js).
  const slug = String(invoice?.businessType ?? '').trim().toLowerCase()
  if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)) return slug
  return 'cafe'
}

/** The partner kitchen an invoice was sold for, or null. */
export function invoicePartner(invoice, partners) {
  const type = invoiceBusinessType(invoice)
  return (partners ?? []).find((p) => p.id === invoice?.brandId || p.slug === type) ?? null
}

export function expenseBusinessType(expense) {
  const raw = String(expense?.businessType ?? '').trim().toLowerCase()
  return normalizeBusinessType(raw) || raw || 'cafe'
}

/**
 * What this café calls the counter something was filed under. A café with one
 * counter gets that counter's name whatever the record says, since older rows
 * carry 'cafe' for every café. Null when there is no honest answer.
 */
export function counterName(type, brands) {
  const all = brands ?? []
  const counters = all.filter((b) => !b.partner)
  const match = all.find((b) => b.slug === type)
  if (match) return match.name
  if (counters.length === 1) return counters[0].name
  if (type === 'combined' || type === 'both') return counters.map((b) => b.name).join(' + ') || null
  return null
}
