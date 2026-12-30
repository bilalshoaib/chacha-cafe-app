'use client'
import { businessTypeShortLabel, counterName, normalizeBusinessType } from '@/constants/businessTypes.js'

/**
 * `brands` is the café's own counters, which names them as this café does.
 * `partnerName` labels a partner kitchen's sale.
 */
export default function BusinessTypeBadge({ type, className = '', partnerName = null, brands = null }) {
  if (partnerName) return <span className={`badge-business badge-business-partner ${className}`.trim()}>{partnerName}</span>
  const known = type === 'both' || type === 'combined' ? type : normalizeBusinessType(type)
  const t = known || 'cafe'
  let label = businessTypeShortLabel(t)
  // The short labels belong to a café that really has those counters.
  if (brands?.length) {
    const counters = brands.filter((b) => !b.partner)
    const shared = (known === 'both' || known === 'combined') && counters.length > 1
    const short = counters.length > 1 && counters.some((b) => b.slug === known)
    if (!shared && !short) label = counterName(type, brands) ?? '—'
  }
  return <span className={`badge-business badge-business-${t} ${className}`.trim()}>{label}</span>
}
