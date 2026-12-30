import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/session'
import { loadMenu, saveMenu, parseDealIncludes } from '@/lib/repositories/menuRepository'
import { dealBusinessType, itemMatchesBusiness, parseDealSplits, resolveCounter } from '@/lib/businessTypes'

function validateDealIncludes(menu, includes, businessType) {
  const parsed = parseDealIncludes(includes, new Set(menu.items.map((i) => i.id)))
  if (parsed.error) return parsed

  // A non-combined deal may only bundle items belonging to that business.
  for (const inc of parsed.includes) {
    const item = menu.items.find((i) => i.id === inc.itemId)
    if (item && businessType !== 'combined' && !itemMatchesBusiness(item, businessType)) {
      return { error: `Included item "${item.name}" is not available for ${menu.brands.find((b) => b.slug === businessType)?.name ?? businessType}.` }
    }
  }
  return parsed
}

export async function PATCH(request, { params }) {
  const ctx = await requireTenant()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const menu = await loadMenu(ctx)
  const idx = menu.deals.findIndex((d) => d.id === id)
  if (idx === -1) return NextResponse.json({ error: 'Deal not found' }, { status: 404 })

  const deal = menu.deals[idx]
  const body = await request.json().catch(() => ({}))
  const { name, price, includes, businessType, splits } = body

  if (name !== undefined) {
    if (!name || typeof name !== 'string' || !String(name).trim()) {
      return NextResponse.json({ error: 'name is required' }, { status: 400 })
    }
    deal.name = String(name).trim().slice(0, 120)
  }

  const incomingBt = businessType !== undefined
    ? (String(businessType).toLowerCase() === 'combined' ? 'combined' : resolveCounter(businessType, menu.brands))
    : null
  if (businessType !== undefined) {
    if (!incomingBt) return NextResponse.json({ error: 'Choose which business this deal belongs to.' }, { status: 400 })
    deal.businessType = incomingBt
  }

  const effectiveBt = deal.businessType === 'combined' ? 'combined' : dealBusinessType(deal, menu.items)

  if (effectiveBt === 'combined') {
    if (price !== undefined || splits !== undefined) {
      const newPrice = price !== undefined ? Number(price) : deal.price
      if (!Number.isFinite(newPrice) || newPrice <= 0) return NextResponse.json({ error: 'price must be a positive number' }, { status: 400 })
      const rounded = Math.round(newPrice * 100) / 100
      const parsed = parseDealSplits(splits ?? deal.splits, menu.brands, rounded)
      if (parsed.error) return NextResponse.json({ error: parsed.error }, { status: 400 })
      deal.price = rounded
      deal.splits = parsed.splits
    }
  } else {
    delete deal.splits
    if (price !== undefined) {
      const p = Number(price)
      if (!Number.isFinite(p) || p <= 0) return NextResponse.json({ error: 'price must be a positive number' }, { status: 400 })
      deal.price = Math.round(p * 100) / 100
    }
  }

  if (includes !== undefined) {
    const validated = validateDealIncludes(menu, includes, effectiveBt)
    if (validated.error) return NextResponse.json({ error: validated.error }, { status: 400 })
    deal.includes = validated.includes
  }

  await saveMenu(ctx, menu)
  return NextResponse.json(deal)
}
