import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

let held: string[] = []
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/orders', useRouter: () => ({}) }))
vi.mock('./permissions-provider', () => ({ usePermissions: () => ({ can: (p: string) => held.includes(p), email: '' }) }))
vi.mock('./sign-out-button', () => ({ default: () => null }))
vi.mock('@/components/pwa/InstallAppControl', () => ({ InstallAppControl: () => null }))
vi.mock('@/components/pwa/PushToggleButton', () => ({ PushToggleButton: () => null }))
vi.mock('@/lib/use-brand-logo', () => ({ useBrandLogo: () => null }))

import AdminSidebar, { NAV_GROUPS } from './admin-sidebar'

const items = NAV_GROUPS.flatMap((g) => g.items)

describe('admin sidebar', () => {
  it('has the eleven groups in order, none empty', () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual([
      'Overview', 'Catalogue', 'Promotions', 'Order Management', 'Delivery & Logistics',
      'Customers & Loyalty', 'Reporting', 'Marketing & Growth', 'User & Settings', 'System Configuration',
      'Design Page',
    ])
    expect(NAV_GROUPS.every((g) => g.items.length > 0)).toBe(true)
  })

  it('lists each page once', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    expect(new Set(items.map((i) => i.href)).size).toBe(items.length)
  })

  it('opens Kitchen Display and Live Dispatch in /ops, never /kitchen', () => {
    held = items.map((i) => i.permission)
    const html = renderToStaticMarkup(<AdminSidebar />)
    expect(html).toMatch(/href="\/ops\?view=kitchen"[^>]*>(?:(?!<\/a>).)*Kitchen Display/)
    expect(html).toMatch(/href="\/ops\?view=dispatch"[^>]*>(?:(?!<\/a>).)*Live Dispatch/)
    expect(html).not.toMatch(/href="\/(kitchen|admin\/dispatch)"/)
  })

  it('shows only the groups the staff member can use, keeping their numbers', () => {
    held = ['Orders']
    const html = renderToStaticMarkup(<AdminSidebar />)
    expect(html).toContain('href="/admin/orders"')
    expect(html).toMatch(/>04<\/span>Order Management/)
    expect(html).not.toContain('Overview')
    expect(html).not.toContain('Live Dispatch')
  })
})
