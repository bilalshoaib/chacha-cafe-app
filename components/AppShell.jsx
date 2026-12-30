'use client'
import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/context/AuthContext.jsx'
import { useBranding } from '@/context/BrandingContext.jsx'
import { OrdersProvider, useOrders } from '@/context/OrdersContext.jsx'
import ImpersonationBanner from '@/components/ImpersonationBanner.jsx'
import BrandMark from '@/components/BrandMark.jsx'
import ThemeToggle from '@/components/ThemeToggle.jsx'
import LanguageToggle from '@/components/LanguageToggle.jsx'
import { useT } from '@/context/LanguageContext.jsx'
import NavPending from '@/components/NavPending.jsx'
import TopNav from '@/components/TopNav.jsx'
import Skeleton from '@/components/Skeleton.jsx'
import RouteSkeleton from '@/components/RouteSkeleton.jsx'
import { ADD_MENU_ITEM_HASH } from '@/constants/categories.js'

/**
 * A tab in the header.
 *
 * NavPending is what makes a press visible before the screen it names arrives;
 * see the note on it for why that was needed at all.
 *
 * `active` overrides the path match for tabs whose section covers more than
 * their own href — Settings is current on /settings/team but not on
 * /settings/reports, which has a tab of its own.
 */
function NavLink({ href, children, className, onClick, end = false, active }) {
  const pathname = usePathname()
  const t = useT()
  let isActive
  if (active !== undefined) {
    isActive = active
  } else if (end) {
    isActive = pathname === href
  } else {
    isActive = pathname === href || pathname.startsWith(href + '/')
  }
  const cls = [isActive ? 'active' : '', className].filter(Boolean).join(' ') || undefined

  return (
    <Link href={href} className={cls} onClick={onClick}>
      {typeof children === 'string' ? t(children) : children}
      <NavPending />
    </Link>
  )
}

/**
 * The navigation for somebody who runs the platform rather than a café.
 *
 * Same sidebar shell as the café app (`.side-nav` / mobile drawer), on the
 * console's own slate palette — so the two halves of the product read as one
 * app rather than two. The café's own tabs — Take order, Create deal, Menu
 * items — are not merely useless here, they are unreachable: every one of
 * those screens needs a tenant, and middleware sends this account back to the
 * café list. So the nav is just the two places a platform owner goes.
 */
function PlatformNav({ onLogout }) {
  const t = useT()
  const branding = useBranding()
  const [navOpen, setNavOpen] = useState(false)
  const closeNav = () => setNavOpen(false)
  const name = branding?.name || 'Platform'

  // One list, rendered twice — the fixed sidebar and the mobile drawer.
  // `onNavigate` closes the drawer; the sidebar passes nothing.
  const renderLinks = (onNavigate) => (
    <>
      <NavLink href="/platform" end onClick={onNavigate}>Cafés</NavLink>
      <NavLink href="/platform/finance" onClick={onNavigate}>Books</NavLink>
    </>
  )

  return (
    <>
      <TopNav
        items={[
          { href: '/platform', label: 'Cafés', end: true },
          { href: '/platform/finance', label: 'Books' },
        ]}
        tagline="Platform"
        onLogout={onLogout}
      />
      <div className="mobile-topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <h1>{name}</h1>
        </div>
        <button
          type="button"
          className="hamburger-btn"
          aria-label="Open navigation"
          aria-expanded={navOpen}
          onClick={() => setNavOpen(true)}
        >
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
        </button>
      </div>

      <aside className="side-nav">
        <div className="side-nav-brand">
          <span className="brand-mark" aria-hidden="true" />
          <div className="side-nav-brand-text">
            <div className="side-nav-name">{name}</div>
            <div className="side-nav-sub">Platform administration</div>
          </div>
        </div>
        <nav className="side-nav-links" aria-label="Main">{renderLinks()}</nav>
        <div className="side-nav-footer">
          <LanguageToggle />
          <ThemeToggle />
          <button type="button" className="side-nav-logout" onClick={onLogout}>
            {t('Log out')}
          </button>
        </div>
      </aside>

      {navOpen && (
        <div className="mobile-nav-overlay" onClick={closeNav} aria-hidden="true" />
      )}
      <nav
        className={`mobile-nav-drawer${navOpen ? ' mobile-nav-open' : ''}`}
        aria-label="Mobile navigation"
      >
        <div className="mobile-nav-header">
          <span className="mobile-nav-title">{t('Menu')}</span>
          <button type="button" className="mobile-nav-close" aria-label="Close navigation" onClick={closeNav}>
            ✕
          </button>
        </div>
        <div className="mobile-nav-links">{renderLinks(closeNav)}</div>
        <div className="mobile-nav-footer">
          <LanguageToggle />
          <ThemeToggle />
          <button type="button" className="mobile-nav-logout" onClick={() => { closeNav(); onLogout() }}>
            {t('Log out')}
          </button>
        </div>
      </nav>
    </>
  )
}

/**
 * The navigation for a partner kitchen's own login: its till, its prices and
 * its sales, and nothing of the café's. Rendered outside OrdersProvider, which
 * loads the café's menu, tabs and invoice numbers — every one of those routes
 * refuses this account, and a 401 reads to the client as a dead session.
 */
function PartnerNav({ user, onLogout }) {
  const t = useT()
  const branding = useBranding()
  const [navOpen, setNavOpen] = useState(false)
  const closeNav = () => setNavOpen(false)
  const base = `/partners/${user?.partnerId ?? ''}`

  const renderLinks = (onNavigate) => (
    <>
      <NavLink href={base} end onClick={onNavigate}>Take order</NavLink>
      <NavLink href={`${base}/quick`} onClick={onNavigate}>Quick order</NavLink>
      <NavLink href={`${base}/prices`} onClick={onNavigate}>My menu &amp; prices</NavLink>
      <NavLink href={`${base}/report`} onClick={onNavigate}>Sales &amp; settlement</NavLink>
      <NavLink href="/settings/appearance" onClick={onNavigate}>Appearance</NavLink>
      <NavLink href="/settings/password" onClick={onNavigate}>Password</NavLink>
    </>
  )

  return (
    <>
      <TopNav
        items={[
          { href: base, label: 'Take order', end: true },
          { href: `${base}/quick`, label: 'Quick order' },
          { href: `${base}/prices`, label: 'Menu & prices' },
          { href: `${base}/report`, label: 'Sales' },
        ]}
        tagline="Partner kitchen"
        accountLinks={[
          { href: '/settings/appearance', label: 'Appearance', icon: '🎨' },
          { href: '/settings/password', label: 'Password', icon: '🔑' },
        ]}
        onLogout={onLogout}
      />
      <div className="mobile-topbar">
        <div className="brand">
          <BrandMark />
          <h1>{branding?.name}</h1>
        </div>
        <button
          type="button"
          className="hamburger-btn"
          aria-label="Open navigation"
          aria-expanded={navOpen}
          onClick={() => setNavOpen(true)}
        >
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
        </button>
      </div>

      <aside className="side-nav">
        <div className="side-nav-brand">
          <BrandMark />
          <div className="side-nav-brand-text">
            <div className="side-nav-name">{branding?.name}</div>
            <div className="side-nav-sub">Partner kitchen</div>
          </div>
        </div>
        <nav className="side-nav-links" aria-label="Main">{renderLinks()}</nav>
        <div className="side-nav-footer">
          <LanguageToggle />
          <ThemeToggle />
          <button type="button" className="side-nav-logout" onClick={onLogout}>
            {t('Log out')}
          </button>
        </div>
      </aside>

      {navOpen && (
        <div className="mobile-nav-overlay" onClick={closeNav} aria-hidden="true" />
      )}
      <nav
        className={`mobile-nav-drawer${navOpen ? ' mobile-nav-open' : ''}`}
        aria-label="Mobile navigation"
      >
        <div className="mobile-nav-header">
          <span className="mobile-nav-title">{t('Menu')}</span>
          <button type="button" className="mobile-nav-close" aria-label="Close navigation" onClick={closeNav}>
            ✕
          </button>
        </div>
        <div className="mobile-nav-links">{renderLinks(closeNav)}</div>
        <div className="mobile-nav-footer">
          <LanguageToggle />
          <ThemeToggle />
          <button type="button" className="mobile-nav-logout" onClick={() => { closeNav(); onLogout() }}>
            {t('Log out')}
          </button>
        </div>
      </nav>
    </>
  )
}

function AppNav({ user, onLogout }) {
  const t = useT()
  const branding = useBranding()
  const pathname = usePathname()
  // Each partner kitchen gets its own till, beside the café's, so a sale for
  // it is never rung up on the café's screen by mistake.
  const { menu } = useOrders()
  const partners = menu.partners ?? []
  const [navOpen, setNavOpen] = useState(false)
  const closeNav = () => setNavOpen(false)

  const invoicesActive = pathname === '/invoices' || pathname.startsWith('/invoices/')
  const expensesActive = pathname === '/expenses' || pathname.startsWith('/expenses/')
  const settingsActive = pathname.startsWith('/settings') && !pathname.startsWith('/settings/reports')

  // One list, rendered twice — in the fixed sidebar and in the mobile drawer.
  // `onNavigate` closes the drawer; the sidebar passes nothing.
  //
  // The platform-console link the design's prototype shows in this sidebar is
  // deliberately absent: it exists only in the prototype. A platform owner
  // signs in like anyone else and AppShell's `runningPlatform` branch hands
  // them the console; there is no café nav for them to see this from.
  const renderLinks = (onNavigate) => (
    <>
      <NavLink href="/" end onClick={onNavigate}>Home</NavLink>
      <NavLink href="/orders" end onClick={onNavigate}>Take order</NavLink>
      <NavLink href="/orders/quick" onClick={onNavigate}>Quick order</NavLink>
      {partners.map((p) => (
        <NavLink key={p.id} href={`/partners/${p.id}`} onClick={onNavigate}>{p.name}</NavLink>
      ))}
      <NavLink href="/deals" onClick={onNavigate}>Create deal</NavLink>
      <NavLink href="/menu" onClick={onNavigate}>Menu items</NavLink>
      <NavLink href="/invoices" active={invoicesActive} onClick={onNavigate}>Invoices</NavLink>
      {user?.role !== 'counter_cashier' ? (
        <NavLink href="/expenses" active={expensesActive} onClick={onNavigate}>Expenses</NavLink>
      ) : null}
      <NavLink href="/settings" active={settingsActive} onClick={onNavigate}>Settings</NavLink>
      {user?.role === 'super_admin' ? (
        <NavLink href="/settings/reports" onClick={onNavigate}>Reports</NavLink>
      ) : null}
    </>
  )

  // The header layout's copy of the list above — the same sections in the
  // same order. See TopNav.
  const topItems = [
    { href: '/', label: 'Home', end: true },
    { href: '/orders', label: 'Take order', end: true },
    { href: '/orders/quick', label: 'Quick order' },
    ...partners.map((p) => ({ href: `/partners/${p.id}`, label: p.name })),
    { href: '/deals', label: 'Create deal' },
    { href: '/menu', label: 'Menu items' },
    { href: '/invoices', label: 'Invoices', active: invoicesActive },
    ...(user?.role !== 'counter_cashier' ? [{ href: '/expenses', label: 'Expenses', active: expensesActive }] : []),
    { href: '/settings', label: 'Settings', active: settingsActive },
    ...(user?.role === 'super_admin' ? [{ href: '/settings/reports', label: 'Reports' }] : []),
  ]

  return (
    <>
      <TopNav
        items={topItems}
        tagline={branding?.tagline}
        accountLinks={[
          { href: '/settings/appearance', label: 'Appearance', icon: '🎨' },
          { href: '/settings/password', label: 'Password', icon: '🔑' },
        ]}
        onLogout={onLogout}
      />
      {/* Mobile-only strip: brand on the left, hamburger on the right. The
          fixed sidebar takes its place from 900px up. */}
      <div className="mobile-topbar">
        <div className="brand">
          <BrandMark />
          <h1>{branding?.name}</h1>
        </div>
        <button
          type="button"
          className="hamburger-btn"
          aria-label="Open navigation"
          aria-expanded={navOpen}
          onClick={() => setNavOpen(true)}
        >
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
        </button>
      </div>

      <aside className="side-nav">
        <div className="side-nav-brand">
          <BrandMark />
          <div className="side-nav-brand-text">
            <div className="side-nav-name">{branding?.name}</div>
            {branding?.tagline ? (
              <div className="side-nav-sub">{branding.tagline}</div>
            ) : (
              <div className="side-nav-sub">Point of sale</div>
            )}
          </div>
        </div>
        <nav className="side-nav-links" aria-label="Main">{renderLinks()}</nav>
        <div className="side-nav-footer">
          {/* No "Platform console" link here on purpose. A platform owner with
              no café is routed straight to the console by middleware and never
              renders this nav; one who has opened a café is impersonating, and
              the ImpersonationBanner's "Exit" is their way back. The prototype's
              always-on link was a prototype convenience. */}
          <LanguageToggle />
          <ThemeToggle />
          <button type="button" className="side-nav-logout" onClick={onLogout}>
            {t('Log out')}
          </button>
        </div>
      </aside>

      {navOpen && (
        <div className="mobile-nav-overlay" onClick={closeNav} aria-hidden="true" />
      )}
      <nav
        className={`mobile-nav-drawer${navOpen ? ' mobile-nav-open' : ''}`}
        aria-label="Mobile navigation"
      >
        <div className="mobile-nav-header">
          <span className="mobile-nav-title">{t('Menu')}</span>
          <button type="button" className="mobile-nav-close" aria-label="Close navigation" onClick={closeNav}>
            ✕
          </button>
        </div>
        <div className="mobile-nav-links">{renderLinks(closeNav)}</div>
        <div className="mobile-nav-footer">
          <LanguageToggle />
          <ThemeToggle />
          <button type="button" className="mobile-nav-logout" onClick={() => { closeNav(); onLogout() }}>
            {t('Log out')}
          </button>
        </div>
      </nav>
    </>
  )
}

export default function AppShell({ children }) {
  const t = useT()
  const { authenticated, authLoading, user, logout } = useAuth()
  const pathname = usePathname()

  async function handleLogout() {
    await logout()
    // A full document load, for the same reason sign-in does one: the layout
    // resolves the café's name, colours and logo on the server, and a
    // client-side navigation leaves that already-rendered layout in place. The
    // sign-in page would otherwise keep wearing the café that just signed out,
    // and the next café to sign in would inherit it.
    window.location.assign('/login')
  }

  // Every open cart, the menu and the café's items live in OrdersProvider, and
  // none of them survive a change of café. Keying the provider on which café is
  // being acted as makes React throw the old one away and mount a clean one —
  // on sign-in, on sign-out, and when a support session opens or drops. Before
  // this, signing out of one café and into another left the first café's menu
  // and its half-built orders on screen until the page was reloaded by hand.
  const tenantKey = user?.effectiveTenantId ?? user?.tenantId ?? 'signed-out'

  if (authLoading) {
    // The login screen is the one place this must not draw a header: it has no
    // café to name yet, and sketching one above the sign-in form would promise
    // an app the visitor is not in. There it waits blank rather than lying
    // about what is coming.
    if (pathname === '/login') return <div className="app" />
    return (
      <div className="app-shell">
        <aside className="side-nav" aria-hidden="true">
          <div className="side-nav-brand">
            <Skeleton width="2.1rem" height="2.1rem" className="skeleton-brand-mark" />
            <div className="skeleton-brand-lines">
              <Skeleton width="7rem" height="1rem" />
              <Skeleton width="4.5rem" height="0.65rem" />
            </div>
          </div>
          <div className="side-nav-links">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} width="100%" height="2rem" />
            ))}
          </div>
        </aside>
        <div className="app-main">
          <RouteSkeleton />
        </div>
      </div>
    )
  }

  if (!authenticated) {
    // Home page is full-screen (has its own layout); other public pages still get the app wrapper
    const isHome = pathname === '/'
    return (
      <OrdersProvider key={tenantKey}>
        {isHome ? children : <div className="app">{children}</div>}
      </OrdersProvider>
    )
  }

  if (user?.role === 'partner') {
    return (
      <div className="app-shell">
        <PartnerNav user={user} onLogout={() => void handleLogout()} />
        <div className="app-main">{children}</div>
      </div>
    )
  }

  // No café of their own and none opened: the platform's own chrome. Opening a
  // café gives the session a tenant, and everything below renders as usual.
  const runningPlatform = user?.platformOwner && !user?.effectiveTenantId

  if (runningPlatform) {
    return (
      <div className="app-shell app--platform">
        <PlatformNav onLogout={() => void handleLogout()} />
        <div className="app-main">
          <ImpersonationBanner />
          {children}
        </div>
      </div>
    )
  }

  return (
    <OrdersProvider key={tenantKey}>
      <div className="app-shell">
        <AppNav user={user} onLogout={() => void handleLogout()} />
        <div className="app-main">
          <ImpersonationBanner />
          {children}
          {pathname !== '/' ? (
            <footer className="foot">
              <span>
                <Link href={`/menu${ADD_MENU_ITEM_HASH}`} className="foot-link">
                  {t('Add menu item')}
                </Link>
              </span>
            </footer>
          ) : null}
        </div>
      </div>
    </OrdersProvider>
  )
}
