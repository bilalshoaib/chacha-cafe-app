'use client'
import { use, useEffect } from 'react'
import { PartnerTillProvider } from '@/components/PartnerTill.jsx'

/**
 * Holds a partner kitchen's cart across its two till views — /partners/[id]
 * (classic) and /partners/[id]/quick (tiles) — so switching between them keeps
 * the order, as the café's own two tills do.
 *
 * Also marks <html> with data-till="partner" while any partner screen is open,
 * so the page ground takes the partner tint (01-base.css) and nobody rings a
 * partner's order up thinking they are on the café's till.
 */
export default function PartnerLayout({ params, children }) {
  const { id } = use(params)

  useEffect(() => {
    const root = document.documentElement
    root.dataset.till = 'partner'
    return () => { delete root.dataset.till }
  }, [])

  return <PartnerTillProvider partnerId={id}>{children}</PartnerTillProvider>
}
