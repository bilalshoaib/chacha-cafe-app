import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/session'
import { loadMenu, saveMenu, newDealId, parseDealIncludes } from '@/lib/repositories/menuRepository'
import { businessKey, dealBusinessType, parseDealSplits, storedCounter } from '@/lib/businessTypes'

export async function POST(request) {
  const ctx = await requireTenant()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const { name, price, includes } = body
  if (!name || typeof price !== 'number' || !Array.isArray(includes) || includes.length === 0) {
    return NextResponse.json({ error: 'name, price (number), and non-empty includes[] required' }, { status: 400 })
  }
  const menu = await loadMenu(ctx)
  const parsedIncludes = parseDealIncludes(includes, new Set(menu.items.map((i) => i.id)))
  if (parsedIncludes.error) return NextResponse.json({ error: parsedIncludes.error }, { status: 400 })
  const cleanIncludes = parsedIncludes.includes

  const rawBt = body.businessType
  const isCombined = String(rawBt ?? '').toLowerCase() === 'combined'

  if (isCombined) {
    const rounded = Math.round(price * 100) / 100
    const { splits, error } = parseDealSplits(body.splits, menu.brands, rounded)
    if (error) return NextResponse.json({ error }, { status: 400 })
    const deal = {
      id: newDealId(),
      name: String(name).trim().slice(0, 120),
      businessType: 'combined',
      price: rounded,
      splits,
      includes: cleanIncludes,
    }
    menu.deals.push(deal)
    await saveMenu(ctx, menu)
    return NextResponse.json(deal, { status: 201 })
  }

  const businessType = storedCounter(businessKey(rawBt) || dealBusinessType({ includes: cleanIncludes }, menu.items), menu.brands)
  const deal = {
    id: newDealId(),
    name: String(name).trim().slice(0, 120),
    businessType,
    price: Math.round(price * 100) / 100,
    includes: cleanIncludes,
  }
  menu.deals.push(deal)
  await saveMenu(ctx, menu)
  return NextResponse.json(deal, { status: 201 })
}
