'use client'
import { useEffect, useRef, useState } from 'react'

/**
 * Ctrl+Enter (⌘+Enter on a Mac) rings up the order from anywhere on the till,
 * so a cashier who has keyed two or three items does not have to reach for
 * the mouse or tab through every field to the "Create invoice" button.
 *
 * It works from inside a text box on purpose — that is where the cursor sits
 * after the last item goes in. Listening on the window in the capture phase
 * runs it ahead of the fields' own Enter handlers, which would otherwise read
 * the press as "pick this item" or "add this line".
 *
 * `onCheckout` is read through a ref, so it may be a fresh closure each
 * render; pass `enabled` false while there is nothing to sell or a sale is
 * already going through.
 *
 * Returns the key label to show on the button: "Ctrl+Enter" or "⌘+Enter".
 */
export default function useCheckoutShortcut(enabled, onCheckout) {
  const latest = useRef({ enabled, onCheckout })
  latest.current = { enabled, onCheckout }

  const [label, setLabel] = useState('Ctrl+Enter')
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setLabel('⌘+Enter')
  }, [])

  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.repeat) return
      e.preventDefault()
      e.stopPropagation()
      const { enabled, onCheckout } = latest.current
      if (enabled) void onCheckout()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return label
}
