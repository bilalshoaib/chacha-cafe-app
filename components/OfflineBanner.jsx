'use client'
import { useOrders } from '@/context/OrdersContext.jsx'
import { useT } from '@/context/LanguageContext.jsx'

/**
 * What the till says when it is selling without a connection.
 *
 * The bar exists because offline selling is only trustworthy if it is
 * visible. A cashier who does not know the connection went down finds out at
 * the end of the day, from a takings figure that does not match the drawer;
 * one who can see it knows to expect the sync and to keep the device on.
 *
 * It shows how many more sales this device can ring up, because that is the
 * one hard limit — the till holds a finite block of invoice numbers and
 * genuinely has to stop when they run out, so a café needs warning rather
 * than a refusal at the counter.
 *
 * Nothing renders when the till is connected and has nothing queued, which is
 * almost always. A permanent "you are online" strip is noise on a screen whose
 * entire job is taking orders quickly.
 */
export default function OfflineBanner() {
  const { online, queuedCount, numbersLeft, menuCachedAt, syncing, syncStuck, syncNow } = useOrders()
  const t = useT()

  // Every sale sits in the queue for the second or two it takes to send, so a
  // queue alone is not news. A send that was tried and left sales behind is.
  if (online && (!queuedCount || !syncStuck)) return null

  const low = numbersLeft <= 5

  return (
    <div className={`offline-banner ${online ? 'offline-banner-syncing' : 'offline-banner-offline'}`} role="status">
      <span className="offline-banner-dot" aria-hidden="true" />
      <div className="offline-banner-text">
        {online ? (
          <strong>{t('Back online')}</strong>
        ) : (
          <strong>{t('No connection — still selling')}</strong>
        )}
        <span className="offline-banner-detail">
          {!online && (
            numbersLeft > 0
              ? t('{n} more sales can be rung up on this device.', { n: numbersLeft })
              : t('No invoice numbers left — reconnect before the next sale.')
          )}
          {online && queuedCount > 0 && (
            t('{n} sales still to send.', { n: queuedCount })
          )}
          {!online && queuedCount > 0 && ` ${t('{n} waiting to send.', { n: queuedCount })}`}
          {!online && menuCachedAt && (
            ` ${t('Prices as of {time}.', { time: new Date(menuCachedAt).toLocaleString() })}`
          )}
        </span>
      </div>
      {!online && low && numbersLeft > 0 ? (
        <span className="offline-banner-warn">{t('Running low')}</span>
      ) : null}
      {online && queuedCount > 0 ? (
        <button type="button" className="btn btn-sm" onClick={syncNow} disabled={syncing}>
          {t(syncing ? 'Sending…' : 'Send now')}
        </button>
      ) : null}
    </div>
  )
}
