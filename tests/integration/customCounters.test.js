/**
 * A café whose counters are not Chacha's: its items, combined deals and
 * expenses have to survive the database, under its own slugs.
 */
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const envPath = path.join(process.cwd(), '.env.local')
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (!process.env[t.slice(0, i).trim()]) process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim()
  }
}

const { pool } = await import('../../lib/db.js')
const { createTenant } = await import('../../lib/repositories/tenantsRepository.js')
const { loadMenu, saveMenu } = await import('../../lib/repositories/menuRepository.js')
const { saveExpenses, findExpenses } = await import('../../lib/repositories/expensesRepository.js')

let tenantId

after(async () => {
  if (tenantId) {
    for (const t of ['expenses', 'deal_splits', 'deal_includes', 'deals', 'menu_items', 'memberships', 'users', 'categories', 'brands', 'locations']) {
      await pool.query(`DELETE FROM ${t} WHERE tenant_id = $1`, [tenantId])
    }
    await pool.query('DELETE FROM tenants WHERE id = $1', [tenantId])
  }
  await pool.end()
})

test('items, combined deals and expenses keep the café’s own counters', async () => {
  const stamp = Date.now()
  const made = await createTenant({
    name: 'Counter Check', slug: `integration-counters-${stamp}`,
    ownerEmail: `counters-${stamp}@integration-test-cafe.invalid`, plan: 'trial',
    brandNames: ['North Riverside Bakery', 'Juice Bar'],
  })
  assert.ok(!made.error, made.error)
  tenantId = made.tenant.id
  const ctx = { tenantId, userId: made.owner.id, role: 'super_admin' }
  const north = 'north-riverside-bakery'

  const menu = await loadMenu(ctx)
  menu.items.push(
    { id: `i-a-${stamp}`, name: 'Bun', category: 'other', businessType: north, price: 600 },
    { id: `i-b-${stamp}`, name: 'Juice', category: 'other', businessType: 'juice-bar', price: 400 },
  )
  menu.deals.push({
    id: `d-${stamp}`, name: 'Both', businessType: 'combined', price: 900,
    splits: { [north]: 500, 'juice-bar': 400 },
    includes: [{ itemId: `i-a-${stamp}`, qty: 1 }, { itemId: `i-b-${stamp}`, qty: 1 }],
  })
  await saveMenu(ctx, menu)
  // Saved twice: a second save must not lose or double the portions.
  await saveMenu(ctx, await loadMenu(ctx))

  const after = await loadMenu(ctx)
  assert.deepEqual(after.items.map((i) => i.businessType).sort(), ['juice-bar', north])
  assert.deepEqual(after.deals[0].splits, { [north]: 500, 'juice-bar': 400 })

  await saveExpenses(ctx, [{ id: `e-${stamp}`, title: 'Flour', amount: 10, category: 'other', businessType: north, spentAt: new Date().toISOString() }])
  const found = await findExpenses(ctx, { businessType: north })
  assert.equal(found.length, 1)
})
