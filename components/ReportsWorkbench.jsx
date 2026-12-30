'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { api } from '@/api.js'
import BusinessTypeBadge from '@/components/BusinessTypeBadge.jsx'
import { counterName } from '@/constants/businessTypes.js'
import Pagination from '@/components/Pagination.jsx'
import ItemBreakdownPicker from '@/components/ItemBreakdownPicker.jsx'
import { expenseCategoryLabel } from '@/utils/expenses.js'
import { moneyFormatter, formatShortDateTime } from '@/utils/formatting.js'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE } from '@/constants/locales.js'
import {
  tradingDay,
  DEFAULT_DAY_START_HOUR,
  DEFAULT_DAY_END_HOUR,
} from '@/lib/tradingDay.js'
import { SkeletonTable } from '@/components/Skeleton.jsx'
import DateRangeFilter, { useDateRange } from '@/components/DateRangeFilter.jsx'

const TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'sellers', label: 'Top sellers' },
  { id: 'expenses', label: 'Expenses' },
]

const INVOICE_PAGE_SIZE = 25

/**
 * A stat card per brand, built from whatever the café actually has.
 *
 * These used to be two entries hardcoded to Chacha's counters. A café with one
 * brand gets none of them — its net sales tile already says the same thing, and
 * showing a single "brand" column next to it would be inventing a distinction
 * the owner does not have.
 */
function brandStats(summary) {
  const brands = summary?.brands ?? []
  if (brands.length < 2) return []
  return brands.map((b) => ({
    key: `brand-${b.slug}`,
    label: b.name,
    value: (_s, money) => money(b.netSales),
    // A partner kitchen's card says how its sales settle, which is the figure
    // the two businesses actually meet over.
    sub: (_s, money) => `${b.invoiceCount} invoice${b.invoiceCount === 1 ? '' : 's'}`
      + (b.partner ? ` · café keeps ${money(b.cafeShare ?? 0)} · pay ${b.name} ${money(b.payable ?? 0)}` : '')
      + (b.partnerSupply ? ` · incl. ${money(b.partnerSupply)} via ${partnerNames(summary)}` : ''),
  }))
}

/** The partner kitchens by name, for saying where a counter's share came from. */
function partnerNames(summary) {
  const names = (summary?.brands ?? []).filter((b) => b.partner).map((b) => b.name)
  return names.length ? names.join(', ') : 'partner kitchens'
}

const SUMMARY_STATS = [
  { key: 'netSales', label: 'Net sales', value: (s, money) => money(s.netSalesTotal), sub: () => 'Excluding returns' },
  { key: 'invoiceCount', label: 'Invoices', value: (s) => s.invoiceCount, sub: () => 'In range' },
  { key: 'grossTotal', label: 'Gross total', value: (s, money) => money(s.grossTotal), sub: () => 'All invoices' },
  { key: 'returns', label: 'Returns', value: (s) => s.returnedCount, sub: (s, money) => `${money(s.returnedTotal)} refunded / voided` },
  { key: 'paidUnpaid', label: 'Paid vs unpaid', value: (s) => `${s.paidCount} / ${s.unpaidCount}`, sub: () => 'Non-returned only' },
  { key: 'delivery', label: '🛵 Delivery charges', value: (s, money) => money(s.deliveryChargesTotal), sub: (s) => `${s.deliveryOrderCount} delivery orders` },
  { key: 'exclDelivery', label: 'Sales excl. delivery', value: (s, money) => money(s.netSalesExclDelivery), sub: () => 'Net sales − delivery charges' },
  // Only for a café that charges tax. Every café on the platform before sales
  // tax existed collects none, and a row of zeroes on their reports screen is
  // a question they have to answer rather than a figure they can use.
  {
    key: 'taxCollected',
    label: 'Sales tax collected',
    value: (s, money) => money(s.taxCollectedTotal ?? 0),
    sub: (s, money) => `On ${money(s.taxableSalesTotal ?? 0)} of sales · for filing`,
    when: (s) => (s?.taxCollectedTotal ?? 0) > 0,
  },
  // Only for a café selling for a partner kitchen: money its cashier took that
  // is the partner's, and so comes off what the café keeps.
  {
    key: 'partnerPayable',
    label: 'Payable to partners',
    value: (s, money) => money(s.partnerPayableTotal ?? 0),
    sub: () => 'Partner sales − café’s supply price',
    // Not under one of the café's own counters, where nothing is payable.
    when: (s) => (s?.brands ?? []).some((b) => b.partner && (!s.business || b.slug === s.business)),
  },
  // Under one of the café's counters: what it earned on its items sold by a
  // partner kitchen — the supply price, already inside net sales above.
  {
    key: 'partnerSupply',
    label: 'Sold via partners',
    value: (s, money) => money(s.partnerSupplyTotal ?? 0),
    sub: (s) => `Your share of ${partnerNames(s)} sales · in net sales`,
    when: (s) => (s?.partnerSupplyTotal ?? 0) > 0,
  },
    { key: 'expenses', label: 'Total expenses', value: (s, money) => money(s.expensesTotal), sub: (s) => `${s.expenseCount} entries · date spent` },
  {
    key: 'netAfterExpenses',
    label: 'Net after expenses',
    value: (s, money) => money(s.netAfterExpenses),
    // Says which subtraction produced the figure, and the subtractions differ:
    // tax only comes off when the café was collecting some.
    sub: (s) => ((s?.taxCollectedTotal ?? 0) > 0
      ? 'Sales excl. delivery & tax − expenses'
      : 'Sales excl. delivery − expenses')
      + ((s?.partnerPayableTotal ?? 0) !== 0 ? ' − partners' : ''),
  },
]

function paymentLabel(method) {
  if (method === 'cash') return 'Cash'
  if (method === 'online') return 'Online / Card'
  return '—'
}
function businessLabel(type, brands) {
  return counterName(type, brands) ?? '—'
}

function buildPdfHtml({ rangeLabel, summary, invoices, expenses, topSellers, sellerSort, businessFilter, paymentFilter, tenantName, money, formatDateTime }) {
  const filterNote = [
    businessFilter !== 'all' ? `Business: ${businessLabel(businessFilter, summary.brands)}` : '',
    paymentFilter !== 'all' ? `Payment: ${paymentLabel(paymentFilter)}` : '',
  ].filter(Boolean).join(' · ')

  const orderTypeLabels = { dine_in: 'Dine In', takeaway: 'Takeaway', delivery: 'Delivery' }
  const invoiceRows = invoices.map((inv) => `
    <tr>
      <td>${businessLabel(inv.businessType, summary.brands)}</td>
      <td>${inv.id}</td>
      <td>${formatDateTime(inv.createdAt)}</td>
      <td>${inv.orderType ? (orderTypeLabels[inv.orderType] ?? inv.orderType) : '—'}</td>
      <td style="text-align:right">${money(inv.total)}</td>
      <td style="text-align:right">${(inv.deliveryCharge ?? 0) > 0 ? money(inv.deliveryCharge) : '—'}</td>
      <td>${inv.returned ? 'Returned' : inv.paid ? 'Paid' : 'Unpaid'}</td>
      <td>${paymentLabel(inv.paymentMethod)}</td>
    </tr>`).join('')

  const sellerRows = topSellers.map((r, i) => `
    <tr>
      <td style="text-align:right">${i + 1}</td>
      <td>${r.label}</td>
      <td>${r.kind === 'deal' ? 'Deal' : 'Item'}</td>
      <td style="text-align:right">${r.qty}</td>
      <td style="text-align:right">${money(r.revenue)}</td>
      <td style="text-align:right">${r.orderCount}</td>
    </tr>`).join('')

  const expenseRows = expenses.map((ex) => `
    <tr>
      <td>${formatDateTime(ex.spentAt)}</td>
      <td>${ex.title || '—'}</td>
      <td>${businessLabel(ex.businessType, summary.brands)}</td>
      <td>${expenseCategoryLabel(ex.category)}</td>
      <td style="text-align:right">${money(ex.amount)}</td>
      <td>${ex.note?.trim() || '—'}</td>
    </tr>`).join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Sales Report — ${rangeLabel}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, sans-serif; font-size: 12px; color: #111; padding: 24px; }
  h1 { font-size: 20px; margin-bottom: 4px; }
  h2 { font-size: 14px; margin: 20px 0 8px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
  p.sub { color: #666; font-size: 11px; margin-bottom: 16px; }
  .stats { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
  .stat { border: 1px solid #e5e7eb; border-radius: 4px; padding: 10px 14px; min-width: 130px; }
  .stat-label { font-size: 10px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.04em; }
  .stat-value { font-size: 18px; font-weight: 700; display: block; margin: 2px 0; }
  .stat-sub { font-size: 10px; color: #6b7280; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th { background: #f9fafb; text-align: left; padding: 6px 8px; border-bottom: 2px solid #e5e7eb; font-weight: 600; }
  td { padding: 5px 8px; border-bottom: 1px solid #f3f4f6; }
  tr:last-child td { border-bottom: none; }
  .footer { margin-top: 24px; color: #9ca3af; font-size: 10px; border-top: 1px solid #e5e7eb; padding-top: 8px; }
</style>
</head>
<body>
<h1>Sales Report</h1>
<p class="sub">${rangeLabel}${filterNote ? ` · Filtered by: ${filterNote}` : ''}</p>
<div class="stats">
  <div class="stat"><span class="stat-label">Net Sales</span><span class="stat-value">${money(summary.netSalesTotal)}</span><span class="stat-sub">Excl. returns</span></div>
  <div class="stat"><span class="stat-label">Sales excl. delivery</span><span class="stat-value">${money(summary.netSalesExclDelivery ?? summary.netSalesTotal)}</span><span class="stat-sub">Net sales − delivery charges</span></div>
  <div class="stat"><span class="stat-label">Delivery charges</span><span class="stat-value">${money(summary.deliveryChargesTotal ?? 0)}</span><span class="stat-sub">${summary.deliveryOrderCount ?? 0} delivery orders</span></div>
  ${(summary.brands ?? []).length > 1 ? (summary.brands ?? []).map((b) => `<div class="stat"><span class="stat-label">${b.name}</span><span class="stat-value">${money(b.netSales)}</span><span class="stat-sub">${b.invoiceCount} invoices${b.partner ? ` · café keeps ${money(b.cafeShare ?? 0)} · pay ${b.name} ${money(b.payable ?? 0)}` : ''}${b.partnerSupply ? ` · incl. ${money(b.partnerSupply)} via ${partnerNames(summary)}` : ''}</span></div>`).join('') : ''}
  ${(summary.partnerSupplyTotal ?? 0) > 0 ? `<div class="stat"><span class="stat-label">Sold via partners</span><span class="stat-value">${money(summary.partnerSupplyTotal)}</span><span class="stat-sub">Share of ${partnerNames(summary)} sales · in net sales</span></div>` : ''}
  ${(summary.brands ?? []).some((b) => b.partner) ? `<div class="stat"><span class="stat-label">Payable to partners</span><span class="stat-value">${money(summary.partnerPayableTotal ?? 0)}</span><span class="stat-sub">Partner sales − café's supply price</span></div>` : ''}
  <div class="stat"><span class="stat-label">Invoices</span><span class="stat-value">${summary.invoiceCount}</span><span class="stat-sub">In range</span></div>
  <div class="stat"><span class="stat-label">Gross Total</span><span class="stat-value">${money(summary.grossTotal)}</span><span class="stat-sub">All invoices</span></div>
  <div class="stat"><span class="stat-label">Returns</span><span class="stat-value">${summary.returnedCount}</span><span class="stat-sub">${money(summary.returnedTotal)} refunded</span></div>
  <div class="stat"><span class="stat-label">Paid / Unpaid</span><span class="stat-value">${summary.paidCount} / ${summary.unpaidCount}</span><span class="stat-sub">Non-returned</span></div>
  ${(summary.taxCollectedTotal ?? 0) > 0 ? `<div class="stat"><span class="stat-label">Sales tax collected</span><span class="stat-value">${money(summary.taxCollectedTotal)}</span><span class="stat-sub">On ${money(summary.taxableSalesTotal ?? 0)} of sales</span></div>` : ''}
  <div class="stat"><span class="stat-label">Expenses</span><span class="stat-value">${money(summary.expensesTotal)}</span><span class="stat-sub">${summary.expenseCount} entries</span></div>
  <div class="stat"><span class="stat-label">Net after expenses</span><span class="stat-value">${money(summary.netAfterExpenses)}</span><span class="stat-sub">Sales excl. delivery − expenses</span></div>
</div>
<h2>Top selling items &amp; deals (by ${sellerSort === 'revenue' ? 'revenue' : 'quantity'})</h2>
${topSellers.length === 0 ? '<p style="color:#6b7280">No sales in this period.</p>' : `<table><thead><tr><th style="text-align:right">#</th><th>Item / Deal</th><th>Type</th><th style="text-align:right">Qty sold</th><th style="text-align:right">Revenue</th><th style="text-align:right">Orders</th></tr></thead><tbody>${sellerRows}</tbody></table>`}
<h2>Invoices (${invoices.length})</h2>
${invoices.length === 0 ? '<p style="color:#6b7280">No invoices match the selected filters.</p>' : `<table><thead><tr><th>Business</th><th>Invoice ID</th><th>Issued</th><th>Order type</th><th style="text-align:right">Total</th><th style="text-align:right">Delivery</th><th>Status</th><th>Payment</th></tr></thead><tbody>${invoiceRows}</tbody></table>`}
<h2>Expenses (${expenses.length})</h2>
${expenses.length === 0 ? '<p style="color:#6b7280">No expenses in this period.</p>' : `<table><thead><tr><th>Spent</th><th>Title</th><th>Business</th><th>Category</th><th style="text-align:right">Amount</th><th>Note</th></tr></thead><tbody>${expenseRows}</tbody></table>`}
<p class="footer">Generated ${new Date().toLocaleString()}${tenantName ? ` · ${tenantName}` : ''}</p>
</body>
</html>`
}

/**
 * The reports screen, for whoever is entitled to read the books.
 *
 * Two screens render this: a café owner opening their own reports from
 * Settings, and the platform owner opening a café's from the console. They are
 * the same screen because they must show the same figures — a second
 * implementation for the console is a second set of totals to disagree with
 * the customer's own.
 *
 * `tenantId` is what separates them. Absent, every request is scoped to the
 * caller's session, as it always was. Present, it names the café being looked
 * at from outside, and the server checks that the caller is the platform owner
 * before honouring it.
 */
export default function ReportsWorkbench({
  tenantId = null,
  tenantName = null,
  title = 'Sales reports',
  subtitle = null,
  backHref = '/settings',
  backLabel = '← Settings',
  // When this café's day opens and closes. The café's own screen reads them
  // from its branding, resolved on the server; the console passes the hours of
  // the café it is looking at, which are not the platform owner's own. Both
  // fall back to the product default, so a screen that renders before its
  // tenant has arrived shows a sane range rather than an empty one.
  dayStartHour = DEFAULT_DAY_START_HOUR,
  dayEndHour = DEFAULT_DAY_END_HOUR,
  // What this café trades and reads in. Props rather than the hook, for the
  // same reason the hours are: the console renders this against a café that is
  // not the one the signed-in session belongs to, and reading the context
  // there would print a Texas café's takings in rupees.
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
}) {
  const money = useMemo(() => moneyFormatter({ locale, currency }), [locale, currency])
  const formatDateTime = useCallback((v) => formatShortDateTime(v, { locale }), [locale])
  // Rows link to the invoice and expense pages, which live inside the café.
  // The platform owner reading from the console has no tenant of their own to
  // open them against, so there they are plain text — a link that lands on a
  // 404 is worse than no link.
  const linkRows = !tenantId
  const hours = useMemo(() => tradingDay({ dayStartHour, dayEndHour }), [dayStartHour, dayEndHour])
  const range = useDateRange({ hours, formatDateTime })
  const { fromIso, toIso, rangeLabel } = range
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [businessFilter, setBusinessFilter] = useState('all')
  const [paymentFilter, setPaymentFilter] = useState('all')
  const [sellerSort, setSellerSort] = useState('qty')
  const [tab, setTab] = useState('summary')
  const [reloadKey, setReloadKey] = useState(0)
  // One slice of state per tab — each is filled by its own endpoint.
  const [summary, setSummary] = useState(null)
  const [invoiceData, setInvoiceData] = useState(null)
  const [invoicePage, setInvoicePage] = useState(1)
  const [sellers, setSellers] = useState(null)
  const [sellerItems, setSellerItems] = useState([])
  const [breakdownItemId, setBreakdownItemId] = useState('')
  const [expenseData, setExpenseData] = useState(null)


  // Range + filters shared by every tab's request.
  const queryParams = useMemo(
    () => ({ from: fromIso, to: toIso, businessType: businessFilter, paymentMethod: paymentFilter, tenantId }),
    [fromIso, toIso, businessFilter, paymentFilter, tenantId],
  )

  // Changing the range or filters invalidates the invoice page cursor.
  useEffect(() => { setInvoicePage(1) }, [fromIso, toIso, businessFilter, paymentFilter])

  // Only the visible tab is fetched, so opening the page costs one small request.
  useEffect(() => {
    if (!fromIso || !toIso) return
    let cancelled = false
    async function run() {
      setError(''); setLoading(true)
      try {
        if (tab === 'summary') {
          const res = await api.getReportSummary(queryParams)
          if (!cancelled) setSummary(res.summary)
        } else if (tab === 'invoices') {
          const res = await api.getReportInvoices({ ...queryParams, page: invoicePage, pageSize: INVOICE_PAGE_SIZE })
          if (!cancelled) setInvoiceData(res)
        } else if (tab === 'sellers') {
          const res = await api.getReportTopSellers({ ...queryParams, sort: sellerSort })
          if (!cancelled) { setSellers(res.topSellers); setSellerItems(res.items ?? []) }
        } else {
          const res = await api.getReportExpenses(queryParams)
          if (!cancelled) setExpenseData(res)
        }
      } catch (e) {
        if (!cancelled) setError(e.message || 'Could not load report')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => { cancelled = true }
  }, [tab, queryParams, fromIso, toIso, invoicePage, sellerSort, reloadKey])

  const selectedItem = useMemo(
    () => sellerItems.find((i) => i.refId === breakdownItemId) ?? null,
    [sellerItems, breakdownItemId],
  )

  // Profit = revenue − (unit cost × units). Null when no cost is recorded for
  // the item, so the page can say "cost not set" rather than imply 100% profit.
  const breakdownProfit = useMemo(() => {
    const cost = selectedItem?.unitCost
    if (!selectedItem || cost == null) return null
    const r = (n) => Math.round(n * 100) / 100
    const alone = r(selectedItem.standaloneRevenue - cost * selectedItem.standaloneQty)
    const inDeals = r(selectedItem.inDealRevenue - cost * selectedItem.inDealQty)
    return { unitCost: cost, alone, inDeals, total: r(alone + inDeals) }
  }, [selectedItem])

  // The PDF spans every tab, so it pulls all four datasets on demand.
  async function downloadPdf() {
    if (!fromIso || !toIso) return
    setPdfLoading(true)
    setError('')
    try {
      const [summaryRes, invoiceRes, sellerRes, expenseRes] = await Promise.all([
        api.getReportSummary(queryParams),
        api.getReportInvoices({ ...queryParams, page: 1, pageSize: 200 }),
        api.getReportTopSellers({ ...queryParams, sort: sellerSort, limit: 200 }),
        api.getReportExpenses(queryParams),
      ])
      const html = buildPdfHtml({
        money,
        formatDateTime,
        rangeLabel,
        summary: summaryRes.summary,
        invoices: invoiceRes.invoices,
        expenses: expenseRes.expenses,
        topSellers: sellerRes.topSellers,
        sellerSort, businessFilter, paymentFilter,
        tenantName,
      })
      const win = window.open('', '_blank', 'width=900,height=700')
      if (!win) return
      win.document.write(html); win.document.close(); win.focus()
      setTimeout(() => { win.print() }, 300)
    } catch (e) {
      setError(e.message || 'Could not build the PDF')
    } finally {
      setPdfLoading(false)
    }
  }

  return (
    <main className="reports-page">
      <div className="reports-head">
        <div>
          <h2>{title}</h2>
          <p className="muted small">
            {subtitle ?? <>Invoice totals by issue date. <strong>Net sales</strong> excludes returned invoices. Super admin only.</>}
          </p>
        </div>
        <div className="reports-head-actions">
          <button type="button" className="primary sm" disabled={pdfLoading || !fromIso || !toIso} onClick={() => void downloadPdf()}>
            {pdfLoading ? 'Building PDF…' : 'Download PDF'}
          </button>
          <Link href={backHref} className="ghost sm">{backLabel}</Link>
        </div>
      </div>

      <section className="card reports-filters-card">
        <DateRangeFilter range={range} />

        {/* Which slice of the range, not which range. Segmented tracks rather
            than the same pills the presets use, so the two questions stop
            looking like one row of eleven buttons. */}
        <div className="reports-filter-row">
          <div className="reports-filter-group">
            <span className="reports-filter-label">Business</span>
            <div className="reports-segmented" role="group" aria-label="Filter by business">
              {[{ id: 'all', label: 'All' }, ...(summary?.brands ?? []).map((b) => ({ id: b.slug, label: b.name }))].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`reports-seg-btn${businessFilter === opt.id ? ' is-active' : ''}`}
                  aria-pressed={businessFilter === opt.id}
                  onClick={() => setBusinessFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="reports-filter-group">
            <span className="reports-filter-label">Payment</span>
            <div className="reports-segmented" role="group" aria-label="Filter by payment method">
              {[{ id: 'all', label: 'All' }, { id: 'cash', label: '💵 Cash' }, { id: 'online', label: '💳 Online / Card' }].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`reports-seg-btn${paymentFilter === opt.id ? ' is-active' : ''}`}
                  aria-pressed={paymentFilter === opt.id}
                  onClick={() => setPaymentFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="reports-tabs" role="tablist" aria-label="Report sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`reports-tab${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error ? (
        <p className="banner error" role="alert">
          {error}{' '}
          <button type="button" className="inline-link-button" onClick={() => setReloadKey((k) => k + 1)}>Retry</button>
        </p>
      ) : null}

      {tab === 'summary' ? (
        loading || summary ? (
          <section className="reports-summary-grid">
            {[SUMMARY_STATS[0], ...brandStats(summary), ...SUMMARY_STATS.slice(1)]
              // A tile can say it does not apply to this café. Filtered while
              // loading too, so a tile does not appear as a skeleton and then
              // vanish once the figures arrive.
              .filter((stat) => !stat.when || stat.when(summary))
              .map((stat) => (
              <article key={stat.key} className="card reports-stat-card">
                <span className="muted small reports-stat-label">{stat.label}</span>
                {loading ? (
                  <>
                    <span className="skeleton skeleton-value" />
                    <span className="skeleton skeleton-sub" />
                  </>
                ) : (
                  <>
                    <strong className="reports-stat-value">{stat.value(summary, money)}</strong>
                    <span className="muted small">{stat.sub(summary, money)}</span>
                  </>
                )}
              </article>
            ))}
          </section>
        ) : null
      ) : null}

      {tab === 'invoices' ? (
        <section className="card reports-table-card">
          <h3 className="sub">Invoices in range{invoiceData ? ` (${invoiceData.pagination.total})` : ''}</h3>
          {loading && !invoiceData ? (
            <SkeletonTable
              label="Loading invoices…"
              rows={5}
              tableClassName="staff-accounts-table reports-invoice-table"
              columns={[
                { key: 'business', label: 'Business' },
                { key: 'invoice', label: 'Invoice', title: true },
                { key: 'issued', label: 'Issued' },
                { key: 'ordertype', label: 'Order type' },
                { key: 'total', label: 'Total', num: true },
                { key: 'delivery', label: 'Delivery', num: true },
                { key: 'status', label: 'Status' },
                { key: 'payment', label: 'Payment' },
              ]}
            />
          ) : !invoiceData || invoiceData.invoices.length === 0 ? (
            <p className="muted">No invoices match the selected filters.</p>
          ) : (
            <>
              <div className="table-scroll">
                <table className="staff-accounts-table reports-invoice-table table-cards">
                  <thead><tr><th scope="col">Business</th><th scope="col">Invoice</th><th scope="col">Issued</th><th scope="col">Order type</th><th scope="col" className="num">Total</th><th scope="col" className="num">Delivery</th><th scope="col">Status</th><th scope="col">Payment</th></tr></thead>
                  <tbody>
                    {invoiceData.invoices.map((inv) => {
                      const orderTypeLabels = { dine_in: '🍽️ Dine In', takeaway: '🛍️ Takeaway', delivery: '🛵 Delivery' }
                      return (
                        <tr key={inv.id}>
                          <td data-label="Business"><BusinessTypeBadge type={inv.businessType} brands={summary?.brands} /></td>
                          <td className="cell-card-title">{linkRows ? <Link href={`/invoices/${inv.id}`} className="team-row-link">{inv.id}</Link> : inv.id}</td>
                          <td className="muted" data-label="Issued">{formatDateTime(inv.createdAt)}</td>
                          <td className="muted small" data-label="Order type">{inv.orderType ? (orderTypeLabels[inv.orderType] ?? inv.orderType) : '—'}</td>
                          <td className="num" data-label="Total">{money(inv.total)}</td>
                          <td className="num muted small" data-label="Delivery">{(inv.deliveryCharge ?? 0) > 0 ? money(inv.deliveryCharge) : '—'}</td>
                          <td data-label="Status">{inv.returned ? <span className="badge-role badge-role-returned">Returned</span> : inv.paid ? <span className="badge-role badge-role-super">Paid</span> : <span className="badge-role badge-role-staff">Unpaid</span>}</td>
                          <td className="muted small" data-label="Payment">{inv.paymentMethod === 'cash' ? '💵 Cash' : inv.paymentMethod === 'online' ? '💳 Online' : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={invoiceData.pagination.page}
                totalPages={invoiceData.pagination.totalPages}
                onChange={setInvoicePage}
                disabled={loading}
              />
            </>
          )}
        </section>
      ) : null}

      {tab === 'sellers' ? (
        <section className="card reports-table-card">
          <div className="reports-sellers-head">
            <div>
              <h3 className="sub">Top selling items &amp; deals</h3>
              <p className="muted small">Line items across non-returned invoices in range.</p>
            </div>
            <div className="reports-filter-btns">
              <button type="button" className={sellerSort === 'qty' ? 'primary sm' : 'ghost sm'} onClick={() => setSellerSort('qty')}>By quantity</button>
              <button type="button" className={sellerSort === 'revenue' ? 'primary sm' : 'ghost sm'} onClick={() => setSellerSort('revenue')}>By revenue</button>
            </div>
          </div>

          {sellerItems.length > 0 ? (
            <div className="reports-item-breakdown">
              <div className="reports-item-select">
                <span className="muted small">Break down an item</span>
                <ItemBreakdownPicker
                  items={sellerItems}
                  value={breakdownItemId}
                  onChange={setBreakdownItemId}
                />
              </div>
              {selectedItem ? (
                <div className="reports-breakdown-panel">
                  <div className="reports-breakdown-stats">
                    <div className="reports-breakdown-stat">
                      <span className="muted small">Sold alone</span>
                      <strong>{selectedItem.standaloneQty}</strong>
                      <span className="reports-breakdown-money">{money(selectedItem.standaloneRevenue)}</span>
                      {breakdownProfit ? (
                        <span className={breakdownProfit.alone < 0 ? 'menu-margin-bad' : 'menu-margin-good'}>
                          {money(breakdownProfit.alone)} profit
                        </span>
                      ) : null}
                    </div>
                    <div className="reports-breakdown-stat">
                      <span className="muted small">Inside deals</span>
                      <strong>{selectedItem.inDealQty}</strong>
                      <span className="reports-breakdown-money">{money(selectedItem.inDealRevenue)}</span>
                      {breakdownProfit ? (
                        <span className={breakdownProfit.inDeals < 0 ? 'menu-margin-bad' : 'menu-margin-good'}>
                          {money(breakdownProfit.inDeals)} profit
                        </span>
                      ) : null}
                      <span className="muted small">{selectedItem.deals.length} deal{selectedItem.deals.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="reports-breakdown-stat reports-breakdown-total">
                      <span className="muted small">Total units</span>
                      <strong>{selectedItem.totalQty}</strong>
                      <span className="reports-breakdown-money">{money(selectedItem.totalRevenue)}</span>
                      {breakdownProfit ? (
                        <span className={breakdownProfit.total < 0 ? 'menu-margin-bad' : 'menu-margin-good'}>
                          {money(breakdownProfit.total)} profit
                        </span>
                      ) : null}
                      <span className="muted small">Alone + in deals</span>
                    </div>
                  </div>
                  <p className="muted small reports-breakdown-note">
                    A deal sells for less than its items would separately, so each item earns a share of what the
                    deal actually took — using the price you set for it inside that deal, or its menu price if you
                    haven’t set one. The shares add back up to the deal’s revenue.
                    {breakdownProfit
                      ? ` Profit uses a cost of ${money(breakdownProfit.unitCost)} per unit.`
                      : ' Set a cost price on this item under Menu items to see profit here.'}
                  </p>
                  {selectedItem.deals.length > 0 ? (
                    <div className="table-scroll">
                      <table className="staff-accounts-table reports-invoice-table table-cards">
                        <thead>
                          <tr>
                            <th scope="col">Sold inside deal</th>
                            <th scope="col" className="num">Units of this item</th>
                            <th scope="col" className="num">Revenue from this item</th>
                            <th scope="col" className="num">Profit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedItem.deals.map((d) => (
                            <tr key={d.label}>
                              <td className="cell-card-title">{d.label}</td>
                              <td className="num" data-label="Units of this item"><strong>{d.qty}</strong></td>
                              <td className="num" data-label="Revenue from this item">{money(d.revenue)}</td>
                              <td className="num">
                                {breakdownProfit ? (
                                  (() => {
                                    const p = Math.round((d.revenue - breakdownProfit.unitCost * d.qty) * 100) / 100
                                    return <span className={p < 0 ? 'menu-margin-bad' : 'menu-margin-good'}>{money(p)}</span>
                                  })()
                                ) : <span className="muted">—</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td className="cell-card-title"><strong>Total from deals</strong></td>
                            <td className="num" data-label="Units of this item"><strong>{selectedItem.inDealQty}</strong></td>
                            <td className="num" data-label="Revenue from this item"><strong>{money(selectedItem.inDealRevenue)}</strong></td>
                            <td className="num">
                              {breakdownProfit
                                ? <strong className={breakdownProfit.inDeals < 0 ? 'menu-margin-bad' : 'menu-margin-good'}>{money(breakdownProfit.inDeals)}</strong>
                                : <span className="muted">—</span>}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : <p className="muted small">This item was never sold as part of a deal in this range.</p>}
                </div>
              ) : null}
            </div>
          ) : null}

          {loading && !sellers ? (
            <SkeletonTable
              label="Loading best sellers…"
              rows={5}
              tableClassName="staff-accounts-table reports-invoice-table"
              columns={[
                { key: 'rank', label: '#', num: true },
                { key: 'label', label: 'Item / Deal', title: true },
                { key: 'type', label: 'Type' },
                { key: 'qty', label: 'Qty sold', num: true },
                { key: 'revenue', label: 'Revenue', num: true },
                { key: 'profit', label: 'Profit', num: true },
                { key: 'orders', label: 'Orders', num: true },
              ]}
            />
          ) : !sellers || sellers.length === 0 ? (
            <p className="muted">No sales in this period.</p>
          ) : (
            <div className="table-scroll">
              <table className="staff-accounts-table reports-invoice-table table-cards">
                <thead><tr><th scope="col" className="num">#</th><th scope="col">Item / Deal</th><th scope="col">Type</th><th scope="col" className="num">Qty sold</th><th scope="col" className="num">Revenue</th><th scope="col" className="num">Profit</th><th scope="col" className="num">Orders</th></tr></thead>
                <tbody>
                  {sellers.map((row, i) => (
                    <tr key={row.key}>
                      <td className="num muted" data-label="#">{i + 1}</td>
                      <td className="cell-card-title">{row.label}</td>
                      <td data-label="Type">{row.kind === 'deal' ? <span className="badge-role badge-role-super">Deal</span> : <span className="badge-role badge-role-staff">Item</span>}</td>
                      <td className="num" data-label="Qty sold"><strong>{row.qty}</strong></td>
                      <td className="num" data-label="Revenue">{money(row.revenue)}</td>
                      <td className="num" data-label="Profit">
                        {row.profit == null
                          ? <span className="muted" title="No cost price set for this item">—</span>
                          : <span className={row.profit < 0 ? 'menu-margin-bad' : 'menu-margin-good'}>{money(row.profit)}</span>}
                      </td>
                      <td className="num muted small" data-label="Orders">{row.orderCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === 'expenses' ? (
        <section className="card reports-table-card">
          <h3 className="sub">Expenses in range{expenseData ? ` (${expenseData.expenses.length})` : ''}</h3>
          {loading && !expenseData ? (
            <SkeletonTable
              label="Loading expenses…"
              rows={5}
              tableClassName="staff-accounts-table reports-invoice-table reports-expense-table"
              columns={[
                { key: 'spent', label: 'Spent' },
                { key: 'title', label: 'Title', title: true },
                { key: 'business', label: 'Business' },
                { key: 'category', label: 'Category' },
                { key: 'amount', label: 'Amount', num: true },
                { key: 'note', label: 'Note' },
              ]}
            />
          ) : !expenseData || expenseData.expenses.length === 0 ? (
            <p className="muted">No expenses with date spent in this period.</p>
          ) : (
            <div className="table-scroll">
              <table className="staff-accounts-table reports-invoice-table reports-expense-table table-cards">
                <thead><tr><th scope="col">Spent</th><th scope="col">Title</th><th scope="col">Business</th><th scope="col">Category</th><th scope="col" className="num">Amount</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {expenseData.expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="muted" data-label="Spent">{formatDateTime(ex.spentAt)}</td>
                      <td className="cell-card-title">{linkRows ? <Link href={`/expenses/${ex.id}`} className="team-row-link">{ex.title || '—'}</Link> : (ex.title || '—')}</td>
                      <td data-label="Business"><BusinessTypeBadge type={ex.businessType ?? 'cafe'} brands={summary?.brands} /></td>
                      <td data-label="Category">{expenseCategoryLabel(ex.category)}</td>
                      <td className="num" data-label="Amount">{money(ex.amount)}</td>
                      <td className="muted small reports-expense-note" data-label="Note">{ex.note?.trim() ? ex.note : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </main>
  )
}
