import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/session'
import { getExpenseById, saveExpenses, deleteExpenseById } from '@/lib/repositories/expensesRepository'
import { listBrands } from '@/lib/repositories/menuRepository'
import { resolveCounter } from '@/lib/businessTypes'

function roundMoney(n) {
  return Math.round(Number(n) * 100) / 100
}

function forbidCashier(session) {
  return session.role === 'counter_cashier'
    ? NextResponse.json({ error: 'Access denied.' }, { status: 403 })
    : null
}

export async function GET(_request, { params }) {
  const ctx = await requireTenant()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = forbidCashier(ctx)
  if (denied) return denied
  const { id } = await params
  const row = await getExpenseById(ctx, id)
  if (!row) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })
  return NextResponse.json(row)
}

export async function PATCH(request, { params }) {
  const ctx = await requireTenant()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = forbidCashier(ctx)
  if (denied) return denied
  const { id } = await params
  const existing = await getExpenseById(ctx, id)
  if (!existing) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })

  const body = await request.json().catch(() => ({}))
  const next = { ...existing }

  if (body.title !== undefined) {
    const t = String(body.title ?? '').trim()
    if (!t) return NextResponse.json({ error: 'Title cannot be empty.' }, { status: 400 })
    next.title = t.slice(0, 200)
  }
  if (body.amount !== undefined) {
    const amt = Number(body.amount)
    if (!Number.isFinite(amt) || amt <= 0) return NextResponse.json({ error: 'Amount must be a positive number.' }, { status: 400 })
    next.amount = roundMoney(amt)
  }
  if (body.category !== undefined) next.category = String(body.category ?? 'other').trim().slice(0, 60) || 'other'
  if (body.note !== undefined) next.note = String(body.note ?? '').trim().slice(0, 500)
  if (body.spentAt !== undefined) {
    const d = new Date(body.spentAt)
    if (Number.isNaN(d.getTime())) return NextResponse.json({ error: 'Invalid spent date.' }, { status: 400 })
    next.spentAt = d.toISOString()
  }
  if (body.businessType !== undefined) {
    const bt = resolveCounter(body.businessType, await listBrands(ctx))
    if (!bt) return NextResponse.json({ error: 'Choose which business this expense belongs to.' }, { status: 400 })
    next.businessType = bt
  }

  await saveExpenses(ctx, [next])
  return NextResponse.json(next)
}

export async function DELETE(_request, { params }) {
  const ctx = await requireTenant()
  if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = forbidCashier(ctx)
  if (denied) return denied
  const { id } = await params
  const deleted = await deleteExpenseById(ctx, id)
  if (!deleted) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })
  return new Response(null, { status: 204 })
}
