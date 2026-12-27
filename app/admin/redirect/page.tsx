import { redirect } from 'next/navigation'
import { getUserPermissions } from '@/lib/get-user-permissions'

const PAGES = [
  { permission: 'Dashboard',          href: '/admin/dashboard'  },
  { permission: 'MenuManager',        href: '/admin'            },
  { permission: 'StoreSettings',      href: '/admin/settings'   },
  { permission: 'DeliveryZones',      href: '/admin/delivery'   },
  { permission: 'Promotions',         href: '/admin/promotions' },
  { permission: 'Fleet',              href: '/admin/drivers'    },
  { permission: 'UserControl',        href: '/admin/staff'      },
  { permission: 'Kitchen',            href: '/kitchen'          },
  { permission: 'Deals',              href: '/admin/deals'      },
  { permission: 'Categories',         href: '/admin/categories' },
  { permission: 'Vouchers',           href: '/admin/vouchers'   },
  { permission: 'Orders',             href: '/admin/orders'     },
  { permission: 'Receipts',           href: '/admin/receipts'   },
  { permission: 'Refunds',            href: '/admin/refunds'    },
  { permission: 'Reports',            href: '/admin/reports'    },
  { permission: 'Analytics',          href: '/admin/analytics'  },
  { permission: 'Loyalty',            href: '/admin/loyalty'    },
  { permission: 'Customers',          href: '/admin/customers'  },
  { permission: 'Marketing',          href: '/admin/marketing'  },
  { permission: 'PriceBooster',       href: '/admin/price-booster' },
]

export default async function AdminRedirectPage() {
  const perms = await getUserPermissions()

  if (!perms) redirect('/sign-in')

  if (perms.isOwner) redirect('/admin/dashboard')

  const first = PAGES.find((p) => perms.permissions.includes(p.permission))
  if (first) redirect(first.href)

  redirect('/sign-in')
}
