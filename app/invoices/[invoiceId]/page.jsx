'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, usePathname, useRouter } from 'next/navigation'
import { api, isOfflineError } from '@/api.js'
import { findQueuedSale } from '@/lib/offline/store.js'
import Modal, { ConfirmActions } from '@/components/Modal.jsx'
import BusinessTypeBadge from '@/components/BusinessTypeBadge.jsx'
import Skeleton, { SkeletonStatus } from '@/components/Skeleton.jsx'
import { counterName, invoiceBusinessType, invoicePartner } from '@/constants/businessTypes.js'
import { categoryLabel, formatItemExtras, moneyFormatter } from '@/utils/formatting.js'
import { useOrders } from '@/context/OrdersContext.jsx'
import { useAuth } from '@/context/AuthContext.jsx'
import { useBranding, useMoney, useLocale } from '@/context/BrandingContext.jsx'
import { useToast } from '@/context/ToastContext.jsx'

const ORDER_TYPE_META = {
  dine_in:  { label: 'Dine In',  icon: '🍽️', cls: 'badge-order-type-dine' },
  takeaway: { label: 'Takeaway', icon: '🛍️', cls: 'badge-order-type-take' },
  delivery: { label: 'Delivery', icon: '🛵', cls: 'badge-order-type-delivery' },
}

function OrderTypeBadge({ type }) {
  if (!type) return null
  const meta = ORDER_TYPE_META[type] ?? { label: type, icon: '', cls: '' }
  return (
    <span className={`badge-order-type ${meta.cls}`}>
      {meta.icon} {meta.label}
    </span>
  )
}

const RECEIPT_STYLES = `@page{size:72mm auto;margin:0}*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Courier New',Courier,monospace;font-size:11px;font-weight:bold;color:#000;width:72mm;padding:2mm 5mm;background:#fff}.center{text-align:center}.right{text-align:right}.bold{font-weight:bold}.dashed{border-top:1px dashed #000;margin:4px 0}.solid{border-top:1px solid #000;margin:4px 0}.order-num-banner{text-align:center;font-size:22px;font-weight:bold;letter-spacing:1px;border:2px solid #000;padding:3px 0;margin-bottom:4px}.shop-name{font-size:16px;font-weight:bold;text-align:center;letter-spacing:1px;margin-bottom:2px}.shop-sub{text-align:center;font-size:10px;margin-bottom:3px}.meta-row{display:flex;justify-content:space-between;font-size:10px;margin:1.5px 0}.order-type-banner{text-align:center;font-size:14px;font-weight:bold;letter-spacing:1.5px;margin:5px 0;padding:4px 0;border-top:2px solid #000;border-bottom:2px solid #000}table{width:100%;border-collapse:collapse;margin:2px 0}th{font-size:10px;font-weight:bold;text-align:left;border-bottom:1px solid #000;padding:1px 0}th.amt-col{text-align:right}td{vertical-align:top;padding:2px 0;font-size:11px}.item-col{width:80%}.amt-col{width:20%;text-align:right;white-space:nowrap}.item-name{font-weight:bold}.item-each{font-size:10px;font-weight:bold;color:#000}.item-disc{font-size:10px;font-weight:bold;color:#000}.inc-line{font-size:10px;font-weight:bold;color:#000}.total-row{display:flex;justify-content:space-between;font-size:13px;font-weight:bold;margin:3px 0}.status-row{text-align:center;font-size:10px;margin:2px 0}.footer{text-align:center;font-size:9px;margin-top:6px}.note-box{font-size:9px;margin:2px 0}.returned-notice{text-align:center;font-weight:bold;font-size:11px;border:1px solid #000;padding:2px 4px;margin:3px 0}`

/**
 * The bordered line across the middle of the receipt: how the order is going
 * out, and where to.
 *
 * The table rides in this banner rather than in a meta row with the invoice
 * number, because it is the one thing on the paper that is read from across a
 * room — a runner holding four tickets is looking for the table, not for
 * inv-1183. Kept on the same line as the order type so it costs no extra
 * height on a 72mm roll, and printed even when the order type is missing,
 * which is the one case that used to render a bare dashed rule.
 */
const orderTypeBanner = (invoice) => {
  const orderTypeLabels = { dine_in: '*** DINE IN ***', takeaway: '*** TAKEAWAY ***', delivery: '*** DELIVERY ***' }
  const typeLine = invoice.orderType ? (orderTypeLabels[invoice.orderType] ?? invoice.orderType.toUpperCase()) : ''
  const tableLine = invoice.tableNumber ? `*** TABLE ${String(invoice.tableNumber).toUpperCase()} ***` : ''
  const line = [typeLine, tableLine].filter(Boolean).join('<br>')
  return line ? `<div class="order-type-banner">${line}</div>` : '<div class="dashed"></div>'
}

/**
 * The printed receipt. Everything naming the café comes from `branding` — the
 * shop name, the line under it and the footer — so a white-labelled install
 * prints its own identity rather than the first customer's.
 *
 * `businessLabel` names the counter the order came from, which for a café with
 * a single brand is the café's own name and so reads as no distinction at all.
 */
/**
 * Which counter an order came from. Still keyed to the cafe/burger pair while
 * the app reads business_type; once it reads brands this becomes the brand's
 * own name, and a single-brand café stops seeing a distinction at all.
 */
function businessLabel(invoice, branding, partners, brands) {
  const partner = invoicePartner(invoice, partners)
  if (partner) return partner.name
  // With one counter there is no distinction to print.
  if ((brands?.length ?? 0) <= 1) return branding?.name ?? ''
  const type = invoiceBusinessType(invoice)
  if (type === 'burger') return 'Burger'
  if (type === 'cafe') return 'Cafe'
  return brands.find((b) => b.slug === type)?.name ?? branding?.name ?? ''
}

function buildReceiptHtml(invoice, itemLabelById, branding, partners, brands) {
  // The printed receipt is built as a string rather than rendered, so it
  // cannot reach the hook the rest of this file uses. It takes the same two
  // values off the branding it is already handed, which is what the hook reads
  // too — so the paper and the screen can never disagree about the currency.
  const money = moneyFormatter({ locale: branding?.locale, currency: branding?.currency })
  const receiptLocale = branding?.locale ?? undefined
  // A partner kitchen's sale is the partner's receipt: its name, its own two
  // lines, and nothing of the café whose till it was rung up on.
  const partner = invoicePartner(invoice, partners)
  const tenantName = branding?.name ?? ''
  const businessName = partner ? partner.name : businessLabel(invoice, branding, partners, brands)
  const shopSub = partner ? (partner.receiptTagline ?? '') : tenantName
  const receiptFooter = partner ? (partner.receiptFooter || partner.name) : (branding?.receiptFooter || tenantName)
  const paymentLine = invoice.paymentMethod === 'cash' ? 'Payment: Cash' : invoice.paymentMethod === 'online' ? 'Payment: Online / Card' : ''
  const lineRows = invoice.lines.map((line) => {
    const extras = formatItemExtras(line)
    const label = (line.kind === 'deal' ? 'Deal: ' : '') + line.name + (extras ? ` (${extras})` : '')
    const lineTotal = money(line.lineTotal)
    const each = line.qty > 1 ? `${line.qty} x ${money(line.unitPrice)}` : ''
    const discRow = (line.discount ?? 0) > 0 ? `<div class="item-disc">Disc: -${money(line.discount)}</div>` : ''
    const includes = line.kind === 'deal' && line.dealIncludes?.length
      ? line.dealIncludes.map((inc) => `<div class="inc-line">&nbsp;&nbsp;${inc.qty}x ${itemLabelById[inc.itemId] || inc.itemId}</div>`).join('')
      : ''
    return `<tr><td class="item-col"><div class="item-name">${label}</div>${each ? `<div class="item-each">${each}</div>` : ''}${discRow}${includes}</td><td class="amt-col">${lineTotal}</td></tr>`
  }).join('')
  const totalDiscountAmt = invoice.lines.reduce((s, l) => s + (l.discount ?? 0), 0)
  const deliveryCharge = invoice.deliveryCharge ?? 0
  const discountSummary = totalDiscountAmt > 0
    ? `<div class="total-row" style="font-size:10px;"><span>Subtotal</span><span>${money(invoice.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0))}</span></div><div class="total-row" style="font-size:10px;"><span>Total Discount</span><span>-${money(totalDiscountAmt)}</span></div>`
    : ''
  const deliveryChargeLine = deliveryCharge > 0
    ? `<div class="total-row" style="font-size:10px;"><span>Subtotal</span><span>${money(invoice.subtotal ?? (invoice.total - deliveryCharge))}</span></div><div class="total-row" style="font-size:10px;"><span>Delivery Charge</span><span>${money(deliveryCharge)}</span></div>`
    : ''
  // Tax, broken out, one row per rate — which is the point of storing the
  // breakdown on the invoice rather than a single figure. A customer disputing
  // a charge, and an inspector checking one, both want to see which tax at
  // which rate, and this is the paper they are holding.
  //
  // Read from the invoice and never recomputed: this receipt may be reprinted
  // a year after the sale, by which time the café's rates have moved on.
  const taxLines = Array.isArray(invoice.taxLines) ? invoice.taxLines : []
  const taxRows = taxLines.map((t) =>
    `<div class="total-row" style="font-size:10px;"><span>${t.name} ${t.rate}%${invoice.taxInclusive ? ' (incl)' : ''}</span><span>${money(t.amount)}</span></div>`,
  ).join('')
  // Under inclusive pricing the tax is inside the total rather than added to
  // it, and a receipt that lists it without saying so reads as if it were
  // added twice.
  const taxIncludedNote = invoice.taxInclusive && (invoice.taxTotal ?? 0) > 0
    ? `<div class="status-row">Total includes ${money(invoice.taxTotal)} tax</div>`
    : ''
  const orderNumBanner = invoice.shiftNumber != null ? '<div class="order-num-banner">ORDER #' + invoice.shiftNumber + '</div>' : ''
  const body = orderNumBanner + `<div class="shop-name">${businessName}</div>${shopSub ? `<div class="shop-sub">${shopSub}</div>` : ''}<div class="dashed"></div><div class="meta-row"><span>Invoice:</span><span>${invoice.id}</span></div><div class="meta-row"><span>Date:</span><span>${new Date(invoice.createdAt).toLocaleString(receiptLocale)}</span></div>${invoice.orderId ? `<div class="meta-row"><span>Order:</span><span>${invoice.orderId}</span></div>` : ''}${orderTypeBanner(invoice)}<table><thead><tr><th class="item-col">Item</th><th class="amt-col">Amt</th></tr></thead><tbody>${lineRows}</tbody></table><div class="solid"></div>${discountSummary}${!discountSummary ? deliveryChargeLine : (deliveryCharge > 0 ? `<div class="total-row" style="font-size:10px;"><span>Delivery Charge</span><span>${money(deliveryCharge)}</span></div>` : '')}${taxRows}<div class="total-row"><span>${invoice.paid || invoice.returned ? 'TOTAL' : 'TOTAL DUE'}</span><span>${money(invoice.total)}</span></div>${taxIncludedNote}<div class="dashed"></div>${paymentLine ? `<div class="status-row">${paymentLine}</div>` : ''}<div class="status-row">${invoice.returned ? '** RETURNED **' : invoice.paid ? 'PAID' : 'UNPAID'}</div>${invoice.returned ? `<div class="returned-notice">** REFUNDED / RETURNED **</div>` : ''}${invoice.returnNote ? `<div class="note-box">Return note: ${invoice.returnNote}</div>` : ''}${invoice.customerNote ? `<div class="note-box">Note: ${invoice.customerNote}</div>` : ''}<div class="dashed"></div><div class="footer">Thank you for visiting!</div><div class="footer">${receiptFooter}</div>`
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Receipt ${invoice.id}</title><style>${RECEIPT_STYLES}</style></head><body>${body}</body></html>`
}

/**
 * Which sale this screen is showing, taken from the address.
 *
 * Normally identical to the route parameter, and deliberately not the same
 * source. Offline, the service worker answers this route with its saved copy
 * of the invoice screen — one copy, reused for every sale, which is what lets
 * a receipt open on a till that has never loaded that URL. The route data
 * baked into that copy names whichever invoice happened to be cached, so the
 * parameter can be a different sale's number entirely. The address is the only
 * thing that names the sale the cashier actually asked for.
 *
 * The source is `usePathname()`, not `window.location`. During a client-side
 * navigation — clicking a row in the list, or the redirect out of checkout —
 * the router state (and so `usePathname()`) flips to the new URL a beat
 * before `window.location` catches up. A memo that read `window.location`
 * then would capture the *previous* page's last segment — `invoices`,
 * `orders` — and, keyed only on the route param, never recompute once the
 * param stopped changing. That was the "No invoice with id orders" a reload
 * cleared. `usePathname()` is both correct here and the right value offline,
 * where it reflects the real requested URL rather than the cached copy's.
 *
 * The parameter stays the fallback for the brief render where `usePathname()`
 * is null, and whenever the last segment is the collection itself.
 */
function useInvoiceIdFromAddress(fromRoute) {
  const routePath = usePathname()
  return useMemo(() => {
    const last = routePath?.split('/').filter(Boolean).pop()
    if (!last || last === 'invoices') return fromRoute
    try {
      return decodeURIComponent(last)
    } catch {
      return last
    }
  }, [fromRoute, routePath])
}

export default function InvoiceDetailPage() {
  const branding = useBranding()
  const money = useMoney()
  const { formatDateTime } = useLocale()
  const invoiceId = useInvoiceIdFromAddress(useParams().invoiceId)
  const { menu, online, queuedCount, syncNow, takeRecentInvoice } = useOrders()
  const router = useRouter()
  const { user } = useAuth()
  const toast = useToast()
  const isCounterCashier = user?.role === 'counter_cashier'
  const tenantId = user?.effectiveTenantId ?? user?.tenantId ?? null
  const [invoice, setInvoice] = useState(null)
  const [invoiceLoading, setInvoiceLoading] = useState(true)
  const [returnNoteDraft, setReturnNoteDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmAction, setConfirmAction] = useState(null)
  const [returnOpen, setReturnOpen] = useState(false)
  const [showPayMethodModal, setShowPayMethodModal] = useState(false)

  // Checkout rings every sale up on the device and sends it a moment later,
  // and this page is where checkout lands — so the device's queue is asked
  // first, and a sale still in it is shown from there, marked `pendingSync`.
  // That is the one thing materially different about it: the figures and the
  // number are final, the server just does not have it yet.
  //
  // Then the invoice checkout itself just returned, if that is this one, and
  // only then the server. `quiet` reloads without the skeleton, for when a
  // pending sale lands and the screen swaps to the server's copy.
  const loadInvoice = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setInvoiceLoading(true)
    try {
      const queued = tenantId ? await findQueuedSale(tenantId, invoiceId) : null
      if (queued) { setInvoice({ ...queued, pendingSync: true }); return }

      const recent = takeRecentInvoice(invoiceId)
      if (recent) { setInvoice(recent); return }

      setInvoice(await api.getInvoice(invoiceId))
    } catch (e) {
      // Offline with nothing queued under this number: nothing to show. A
      // quiet reload keeps what is on screen rather than blanking it.
      if (!quiet) setInvoice(null)
      else if (!isOfflineError(e)) setError(e.message)
    }
    finally { if (!quiet) setInvoiceLoading(false) }
  }, [invoiceId, tenantId, takeRecentInvoice])

  useEffect(() => { void loadInvoice() }, [loadInvoice])

  // The queue shrinking is the sale being sent, so a pending receipt swaps to
  // the stored invoice as soon as it lands, without anybody reloading.
  const pendingSync = Boolean(invoice?.pendingSync)
  useEffect(() => {
    if (pendingSync) void loadInvoice({ quiet: true })
  }, [queuedCount]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Every change to an invoice — paid, returned, edited — is made on the
   * server, so a sale that has not reached it yet is sent first. Usually that
   * is already under way and takes a moment; offline it cannot happen, and
   * the cashier is told so rather than shown a "not found".
   */
  async function ensureSent() {
    if (!invoice?.pendingSync) return
    await syncNow()
    const still = tenantId ? await findQueuedSale(tenantId, invoice.id) : null
    if (still) {
      throw new Error('This sale has not reached the server yet — it can be changed once the connection is back.')
    }
  }

  async function openEditor() {
    setError('')
    setSaving(true)
    try {
      await ensureSent()
      router.push(`/invoices/${invoice.id}/edit`)
    } catch (e) { setError(e.message); toast.error(e.message) }
    finally { setSaving(false) }
  }
  useEffect(() => { if (!invoice) return; setReturnNoteDraft(invoice.returnNote ?? '') }, [invoice])

  const itemLabelById = useMemo(() => {
    const m = {}
    for (const i of menu.items) {
      const x = formatItemExtras(i)
      m[i.id] = x ? `${i.name} · ${x}` : i.name
    }
    return m
  }, [menu.items])

  function closeConfirm() { setConfirmAction(null) }
  function openReturnDialog() {
    if (!invoice) return
    setReturnNoteDraft(invoice.returnNote ?? '')
    setReturnOpen(true)
  }
  function closeReturnDialog() { setReturnOpen(false) }

  async function executeConfirmed() {
    const action = confirmAction; const inv = invoice; closeConfirm()
    if (!action || !inv) return
    if (action === 'unpaid') { await runSetPaid(inv, false); return }
    if (action === 'clearReturn') { await runClearReturn(inv) }
  }

  async function submitReturnFromDialog() {
    if (!invoice) return
    setSaving(true); setError('')
    try {
      await ensureSent()
      await api.updateInvoice(invoice.id, { returned: true, returnNote: returnNoteDraft.trim() })
      await loadInvoice()
      closeReturnDialog()
      toast.success('Return recorded')
    } catch (e) { setError(e.message); toast.error(e.message || 'Could not record return') }
    finally { setSaving(false) }
  }

  async function runSetPaid(inv, paid, paymentMethod) {
    setSaving(true); setError('')
    try {
      const patch = { paid }
      if (paid && paymentMethod) patch.paymentMethod = paymentMethod
      await ensureSent()
      await api.updateInvoice(inv.id, patch)
      await loadInvoice()
      toast.success(paid ? `Invoice marked as paid${paymentMethod ? ` (${paymentMethod})` : ''}` : 'Invoice marked as unpaid')
    }
    catch (e) { setError(e.message); toast.error(e.message || 'Could not update invoice') }
    finally { setSaving(false) }
  }

  async function runClearReturn(inv) {
    setSaving(true); setError('')
    try {
      await ensureSent()
      await api.updateInvoice(inv.id, { returned: false })
      await loadInvoice()
      toast.success('Return status cleared')
    }
    catch (e) { setError(e.message); toast.error(e.message || 'Could not clear return') }
    finally { setSaving(false) }
  }

  const confirmCopy = {
    unpaid: { title: 'Mark this invoice as unpaid?', body: 'The paid timestamp will be removed. Use this if payment was marked by mistake.', confirm: 'Mark as unpaid' },
    clearReturn: { title: 'Clear return status?', body: 'Only use this if the return was recorded by mistake. Lines will become editable again on the edit screen.', confirm: 'Clear return status' },
  }
  const confirmConfig = confirmAction ? confirmCopy[confirmAction] : null

  // Printed from a hidden frame on this page rather than a popup, so the
  // cashier goes straight to the print dialog instead of first getting a
  // second window to print from. The dialog itself is the browser's and no
  // page can skip it; a till that should print with no dialog at all runs
  // Chrome with --kiosk-printing.
  const printing = useRef(false)
  function printReceipt() {
    if (!invoice || printing.current) return
    printing.current = true
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    document.body.appendChild(frame)
    const done = () => {
      printing.current = false
      frame.remove()
    }
    const doc = frame.contentWindow.document
    doc.open(); doc.write(buildReceiptHtml(invoice, itemLabelById, branding, menu.partners, menu.brands)); doc.close()
    // print() blocks until the dialog closes in most browsers; afterprint is
    // for the ones where it returns at once. The timeout is the backstop for
    // a browser that fires neither, so the next print is never locked out.
    frame.contentWindow.addEventListener('afterprint', done, { once: true })
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print() } catch { done(); return }
      setTimeout(() => { if (printing.current) done() }, 60000)
    }, 50)
  }

  // P prints the receipt, so a cashier with a keyboard never has to reach for
  // the mouse between sales — and Ctrl/Cmd+P prints the receipt rather than
  // the screen, which is what anybody pressing it on this page wants. Not
  // while typing into a field, where P is a letter, and not while a dialog is
  // open.
  const dialogOpen = Boolean(confirmAction) || returnOpen || showPayMethodModal
  useEffect(() => {
    if (!invoice || invoiceLoading || dialogOpen) return undefined
    const onKey = (e) => {
      if (e.repeat || e.altKey || e.key.toLowerCase() !== 'p') return
      if (!(e.ctrlKey || e.metaKey) && e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      printReceipt()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [invoice, invoiceLoading, dialogOpen, itemLabelById, branding]) // eslint-disable-line react-hooks/exhaustive-deps

  // Shaped like the sheet below it, so arriving here straight from checkout
  // shows the invoice settling into place rather than a bare line of text.
  if (invoiceLoading) {
    return (
      <main className="invoice-detail-page invoice-detail-view">
        <SkeletonStatus label="Loading invoice…" />
        <header className="invoice-view-toolbar">
          <Skeleton width="8rem" height="1.6rem" />
          <Skeleton width="11rem" height="1.6rem" />
        </header>
        <article className="card invoice-sheet invoice-view-document">
          <div className="invoice-header invoice-view-header">
            <div className="invoice-skeleton-stack">
              <Skeleton width="3.5rem" height="0.7rem" />
              <Skeleton width="12rem" height="1.5rem" />
              <Skeleton width="7rem" height="1.1rem" />
            </div>
            <div className="invoice-skeleton-stack text-right">
              <Skeleton width="3rem" height="0.7rem" />
              <Skeleton width="9rem" height="1rem" />
            </div>
          </div>
          <h2 className="sub invoice-lines-heading"><Skeleton width="6rem" height="1rem" /></h2>
          <div className="invoice-skeleton-lines">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="invoice-skeleton-line">
                <Skeleton width={`${40 + ((i * 11) % 30)}%`} height="0.95rem" />
                <Skeleton width="3.5rem" height="0.95rem" />
              </div>
            ))}
          </div>
          <div className="invoice-skeleton-total">
            <Skeleton width="5rem" height="1.15rem" />
            <Skeleton width="6rem" height="1.15rem" />
          </div>
        </article>
      </main>
    )
  }

  if (!invoice) {
    return (
      <main className="invoice-detail-page invoice-detail-view">
        <nav className="invoice-detail-nav"><Link href="/invoices" className="invoice-return-button">← Back to all invoices</Link></nav>
        <section className="card">
          <h2>Invoice not found</h2>
          <p className="muted">No invoice with id {invoiceId}.</p>
          <Link href="/invoices" className="inline-link">Return to invoice list</Link>
        </section>
      </main>
    )
  }

  return (
    <>
      <main className="invoice-detail-page invoice-detail-view">
        {error ? <p className="banner error" role="alert">{error}</p> : null}
        <header className="invoice-view-toolbar">
          <nav className="invoice-detail-nav"><Link href="/invoices" className="invoice-return-button invoice-toolbar-link">← All invoices</Link></nav>
          <div className="invoice-view-actions">
            <button type="button" className="ghost sm" onClick={printReceipt} title="Or press P">🖨 Print receipt</button>
            <span className="muted small invoice-print-hint">or press P</span>
            {!invoice.returned ? (
              invoice.pendingSync ? (
                <button type="button" className="invoice-edit-link" disabled={saving} onClick={() => void openEditor()}>Edit invoice</button>
              ) : (
                <Link href={`/invoices/${invoice.id}/edit`} className="invoice-edit-link">Edit invoice</Link>
              )
            ) : (
              <span className="muted small invoice-edit-disabled-hint">Returned — not editable</span>
            )}
          </div>
        </header>

        <article className="card invoice-sheet invoice-view-document">
          <div className="invoice-header invoice-view-header">
            <div>
              <p className="invoice-view-kicker muted small">Invoice</p>
              <h1 className="invoice-view-title">{invoice.id}</h1>
              {invoice.shiftNumber != null ? <p className="invoice-order-num">Order #{invoice.shiftNumber}</p> : null}
              <div className="invoice-status-badges">
                <BusinessTypeBadge type={invoiceBusinessType(invoice)} partnerName={invoicePartner(invoice, menu.partners)?.name} brands={menu.brands} />
                <OrderTypeBadge type={invoice.orderType} />
                {invoice.tableNumber ? <span className="badge-table-number">🪑 Table {invoice.tableNumber}</span> : null}
                {invoice.paid ? <span className="badge-paid">Paid</span> : <span className="badge-unpaid">Unpaid</span>}
                {invoice.returned ? <span className="badge-returned">Returned</span> : null}
                {/* Rung up offline and still only on this device. The number
                    and the figures are final — see §2.4 — so the receipt
                    prints normally; what this says is that the sale has not
                    reached the books yet, which is the one thing a manager
                    reconciling a drawer needs to know. */}
                {invoice.pendingSync ? <span className="badge-pending-sync">{online ? '⏳ Sending…' : '⚡ Not yet sent'}</span> : null}
                {invoice.paymentMethod === 'cash' ? <span className="badge-payment-method">💵 Cash</span> : invoice.paymentMethod === 'online' ? <span className="badge-payment-method">💳 Online / Card</span> : null}
              </div>
              {invoice.paid && invoice.paidAt ? (
                <p className="muted small invoice-meta-line">Paid · {formatDateTime(invoice.paidAt)}{invoice.paymentMethod ? ` · ${invoice.paymentMethod === 'cash' ? 'Cash' : 'Online / Card'}` : ''}</p>
              ) : null}
              {invoice.returned && invoice.returnedAt ? <p className="muted small invoice-meta-line">Return recorded · {formatDateTime(invoice.returnedAt)}</p> : null}
              <p className="muted small invoice-meta-line">{invoicePartner(invoice, menu.partners)?.name ?? counterName(invoiceBusinessType(invoice), menu.brands)}</p>
            </div>
            <div className="text-right invoice-view-dates">
              <p className="muted small">Issued</p>
              <p className="invoice-view-date-main">{formatDateTime(invoice.createdAt)}</p>
            </div>
          </div>

          {invoice.returned && invoice.returnNote ? (
            <div className="invoice-return-reason invoice-view-callout">
              <span className="muted">Return note</span>
              <p>{invoice.returnNote}</p>
            </div>
          ) : null}

          {invoice.customerNote ? (
            <div className="invoice-view-note">
              <span className="muted small">Note</span>
              <p>{invoice.customerNote}</p>
            </div>
          ) : null}

          {invoice.orderId ? (
            <p className="muted small invoice-order-ref">Order reference · {invoice.orderId}</p>
          ) : null}
          <h2 className="sub invoice-lines-heading">Line items</h2>
          {(() => {
            const hasLineDiscount = invoice.lines.some((l) => (l.discount ?? 0) > 0)
            const totalDiscount = invoice.lines.reduce((s, l) => s + (l.discount ?? 0), 0)
            return (
              <>
                <div className="table-scroll invoice-view-table-wrap">
                  <table className="inv-table inv-table-view table-cards">
                    <thead>
                      <tr>
                        <th>Description</th>
                        <th>Qty</th>
                        <th>Each</th>
                        {hasLineDiscount ? <th className="num">Discount</th> : null}
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.lines.map((line) => {
                        const extras = formatItemExtras(line)
                        const isCombinedInvoice = invoiceBusinessType(invoice) === 'combined'
                        return (
                          <tr key={line.id}>
                            <td className="cell-card-title">
                              <div className="invoice-line-title">
                                {line.kind === 'deal' ? 'Deal · ' : ''}
                                {line.name}
                                {extras ? ` · ${extras}` : ''}
                                {isCombinedInvoice && line.lineBusinessType ? (
                                  <BusinessTypeBadge
                                    type={line.lineBusinessType}
                                    brands={menu.brands}
                                    className="invoice-line-business-badge"
                                  />
                                ) : null}
                              </div>
                              {line.kind === 'item' ? <div className="muted small">{categoryLabel(line.category)}</div> : null}
                              {line.kind === 'deal' && line.dealIncludes?.length ? (
                                <ul className="includes">
                                  {line.dealIncludes.map((inc, i) => (
                                    <li key={`${line.id}-inc-${i}`}>{inc.qty}× {itemLabelById[inc.itemId] || inc.itemId}</li>
                                  ))}
                                </ul>
                              ) : null}
                            </td>
                            <td data-label="Qty">{line.qty}</td>
                            <td data-label="Each">{money(line.unitPrice)}</td>
                            {hasLineDiscount ? (
                              <td className="num invoice-discount-cell" data-label="Discount">
                                {(line.discount ?? 0) > 0 ? (
                                  <span className="invoice-line-discount-badge">−{money(line.discount)}</span>
                                ) : '—'}
                              </td>
                            ) : null}
                            <td data-label="Amount">{money(line.lineTotal)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {hasLineDiscount || (invoice.deliveryCharge > 0) || (invoice.taxTotal > 0) ? (
                  <div className="invoice-totals-block">
                    {hasLineDiscount ? (
                      <>
                        <div className="total-row subtotal-row">
                          <span>Subtotal (before discounts)</span>
                          <span>{money(invoice.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0))}</span>
                        </div>
                        <div className="total-row discount-summary-row">
                          <span>Total discount</span>
                          <span>− {money(totalDiscount)}</span>
                        </div>
                      </>
                    ) : (
                      <div className="total-row subtotal-row">
                        <span>Subtotal</span>
                        {/* Net of tax when the price included it, so the rows
                            below add up to the total rather than overshooting
                            it by the tax. */}
                        <span>
                          {money(invoice.taxInclusive
                            ? Math.round(((invoice.subtotal ?? invoice.total) - (invoice.taxTotal ?? 0)) * 100) / 100
                            : (invoice.subtotal ?? invoice.total))}
                        </span>
                      </div>
                    )}
                    {(invoice.deliveryCharge > 0) ? (
                      <div className="total-row subtotal-row">
                        <span>🛵 Delivery charge</span>
                        <span>{money(invoice.deliveryCharge)}</span>
                      </div>
                    ) : null}
                    {/* The tax as it was charged, from the invoice's own record
                        of it — not recomputed from the café's current rates,
                        which may have changed since this sale. */}
                    {(invoice.taxLines ?? []).map((t) => (
                      <div key={t.id} className="total-row subtotal-row tax-total-row">
                        <span>{t.name} ({t.rate}%){invoice.taxInclusive ? ' · included' : ''}</span>
                        <span>{money(t.amount)}</span>
                      </div>
                    ))}
                    <div className="total-row big invoice-view-total">
                      <span>{invoice.paid || invoice.returned ? 'Total' : 'Total due'}</span>
                      <strong>{money(invoice.total)}</strong>
                    </div>
                    {invoice.taxInclusive && invoice.taxTotal > 0 ? (
                      <span className="muted small tax-included-note">
                        Total includes {money(invoice.taxTotal)} tax.
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <div className="total-row big invoice-view-total">
                    <span>{invoice.paid || invoice.returned ? 'Total' : 'Total due'}</span>
                    <strong>{money(invoice.total)}</strong>
                  </div>
                )}
              </>
            )
          })()}
        </article>

        <section className="card invoice-detail-actions">
          {!invoice.returned ? (
            <>
              <h2 className="sub">Payment</h2>
              <div className="invoice-actions invoice-payment-actions">
                {invoice.paid ? (
                  !isCounterCashier ? (
                    <button type="button" className="ghost sm" disabled={saving} onClick={() => setConfirmAction('unpaid')}>Mark as unpaid</button>
                  ) : null
                ) : (
                  <button type="button" className="primary sm" disabled={saving} onClick={() => setShowPayMethodModal(true)}>Mark as paid</button>
                )}
                <button type="button" className="ghost danger sm" disabled={saving} onClick={openReturnDialog}>Return or refund</button>
              </div>
            </>
          ) : (
            <div className="invoice-returned-actions">
              <h2 className="sub">Returned invoice</h2>
              <p className="muted small">This invoice is locked for editing. Clear the return status only if it was recorded by mistake.</p>
              <button type="button" className="ghost sm" disabled={saving} onClick={() => setConfirmAction('clearReturn')}>Clear return status (admin)</button>
            </div>
          )}
        </section>

        <nav className="invoice-detail-nav invoice-detail-nav-bottom">
          <Link href="/invoices" className="invoice-return-button">← Back to all invoices</Link>
        </nav>
      </main>

      <Modal
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        busy={saving}
        size="compact"
        title={confirmConfig?.title ?? ''}
        actions={
          <>
            <button type="button" className="ghost" onClick={closeConfirm} disabled={saving}>Cancel</button>
            <button type="button" className="primary" disabled={saving} onClick={() => void executeConfirmed()}>
              {saving ? '…' : confirmConfig?.confirm}
            </button>
          </>
        }
      >
        {confirmConfig ? <p className="confirm-dialog-body">{confirmConfig.body}</p> : null}
      </Modal>

      {showPayMethodModal ? (
        <div className="pay-modal-overlay" role="dialog" aria-modal="true" aria-label="Select payment method">
          <div className="pay-modal">
            <h3 className="pay-modal-title">How was this paid?</h3>
            <p className="muted small pay-modal-sub">Choose the payment method to record with this invoice.</p>
            <div className="pay-modal-options">
              <button
                type="button"
                className="pay-method-btn"
                disabled={saving}
                onClick={() => { setShowPayMethodModal(false); void runSetPaid(invoice, true, 'cash') }}
              >
                <span className="pay-method-icon">💵</span>
                <span className="pay-method-label">Cash</span>
              </button>
              <button
                type="button"
                className="pay-method-btn"
                disabled={saving}
                onClick={() => { setShowPayMethodModal(false); void runSetPaid(invoice, true, 'online') }}
              >
                <span className="pay-method-icon">💳</span>
                <span className="pay-method-label">Online / Card</span>
              </button>
            </div>
            <button
              type="button"
              className="ghost sm pay-modal-cancel"
              onClick={() => setShowPayMethodModal(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <Modal
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        busy={saving}
        title="Record return or refund"
        subtitle="The invoice will be marked Returned and locked. It stays in your history for records."
        actions={
          <ConfirmActions
            onCancel={closeReturnDialog}
            onConfirm={() => void submitReturnFromDialog()}
            busy={saving}
            busyLabel="…"
            confirmLabel="Record return / refund"
          />
        }
      >
        <label className="field invoice-return-dialog-field">
          <span className="field-label">Return note (optional)</span>
          <textarea rows={3} value={returnNoteDraft} onChange={(e) => setReturnNoteDraft(e.target.value)} placeholder="Reason, items returned, how refund was given…" maxLength={300} />
        </label>
      </Modal>
    </>
  )
}
