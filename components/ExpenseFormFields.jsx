'use client'
import { useEffect } from 'react'
import { useCurrencySymbol } from '@/context/BrandingContext.jsx'
import { useOrders } from '@/context/OrdersContext.jsx'
import { EXPENSE_CATEGORIES } from '@/utils/expenses.js'

export default function ExpenseFormFields({
  title,
  setTitle,
  amount,
  setAmount,
  category,
  setCategory,
  businessType,
  setBusinessType,
  spentDate,
  setSpentDate,
  note,
  setNote,
  saving,
}) {
  const { menu } = useOrders()
  const currency = useCurrencySymbol()
  const counters = menu.brands ?? []

  // The page starts from 'cafe', which this café may not have. Keep the value
  // on one of its counters, so what the box shows is what gets saved.
  useEffect(() => {
    if (counters.length && !counters.some((b) => b.slug === businessType)) setBusinessType(counters[0].slug)
  }, [counters, businessType, setBusinessType])

  return (
    <>
      <div className="expenses-form-grid">
        <label className="field">
          <span>Title</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
            placeholder="e.g. Gas refill, Napkins"
            disabled={saving}
          />
        </label>
        <label className="field">
          <span>Amount ({currency})</span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            inputMode="decimal"
            placeholder="0"
            disabled={saving}
          />
        </label>
        <label className="field">
          <span>Category</span>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} disabled={saving}>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {/* Only asked where there is something to choose between, and named
            as this café names its counters. */}
        {counters.length > 1 ? (
          <label className="field">
            <span>Business</span>
            <select
              className="select"
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              disabled={saving}
            >
              {counters.map((b) => (
                <option key={b.slug} value={b.slug}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="field">
          <span>Date spent</span>
          <input type="date" value={spentDate} onChange={(e) => setSpentDate(e.target.value)} disabled={saving} />
        </label>
      </div>
      <label className="field expenses-note-field">
        <span>Note (optional)</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="Vendor, invoice #, etc."
          disabled={saving}
        />
      </label>
    </>
  )
}
