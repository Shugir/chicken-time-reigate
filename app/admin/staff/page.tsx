'use client'

import { useState, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import toast from 'react-hot-toast'
import {
  Loader2, Plus, Pencil, X, Check, Shield, ShieldCheck,
} from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { roleGrants } from '@/lib/staff/promote'
import { AdminDataTable, type Column, type FilterConfig } from '@/components/AdminDataTable'

interface StaffMember {
  id: string
  email: string
  role: 'owner' | 'admin' | 'manager' | 'kitchen' | 'driver' | 'staff'
  permissions: string[]
  created_at: string
  user_id?: string | null
}

const ALL_PERMISSIONS = [
  { key: 'Dashboard',          label: 'Dashboard',           desc: 'View stats and recent orders' },
  { key: 'MenuManager',        label: 'Menu Manager',        desc: 'Add, edit and delete menu items' },
  { key: 'Categories',         label: 'Categories',          desc: 'Manage menu categories and display order' },
  { key: 'StoreSettings',      label: 'Store Settings',      desc: 'Toggle store open/closed and prep time' },
  { key: 'DeliveryZones',      label: 'Delivery Zones',      desc: 'Manage delivery areas and fees' },
  { key: 'Promotions',         label: 'Promotions',          desc: 'Create and manage discount codes' },
  { key: 'Vouchers',           label: 'Vouchers',            desc: 'Issue vouchers, email customers and look up codes' },
  { key: 'Deals',              label: 'Deals',                desc: 'Manage deal sections, categories, deals and checkout rules' },
  { key: 'Fleet',              label: 'Fleet & Drivers',     desc: 'Manage drivers and wages' },
  { key: 'Kitchen',            label: 'Kitchen Display',     desc: 'Access the kitchen order dashboard' },
  { key: 'DispatchController', label: 'Dispatch Controller', desc: 'Manage out-for-delivery orders' },
  { key: 'Driver',             label: 'Driver',              desc: 'Access the driver delivery dashboard' },
  { key: 'UserControl',        label: 'User Control',        desc: 'Manage staff accounts and permissions' },
  { key: 'Loyalty',            label: 'Loyalty Points',      desc: 'View and adjust customer loyalty balances' },
  { key: 'Customers',          label: 'Customers',           desc: 'Find and export customers, edit their details, suspend accounts and send password resets (Owner and Admin always can)' },
  { key: 'Orders',             label: 'Orders',              desc: 'View live and past orders in Order Management' },
  { key: 'OrdersDispatch',     label: 'Manage Orders & Dispatch', desc: 'Accept, move along and cancel orders and assign drivers inside Orders (Owner and Admin always can)' },
  { key: 'Receipts',           label: 'Receipts',            desc: 'View full order history, receipts and CSV export' },
  { key: 'PriceBooster',       label: 'Price Booster',       desc: 'Turn temporary menu price increases on and off (admins/managers)' },
  { key: 'Refunds',            label: 'Refunds',             desc: 'Issue full or partial Stripe refunds (admins/managers)' },
  { key: 'Reports',            label: 'Reports',             desc: 'Expenses, Stripe fees and financial reports (admins/managers)' },
  { key: 'Marketing',          label: 'Marketing',           desc: 'Social links, WhatsApp, tracking pixels and SEO (admins/managers)' },
  { key: 'DesignPage',         label: 'Design Page',         desc: 'Change the homepage picture and products row (Owner, Admin and Manager always can)' },
]

interface StaffForm {
  email:       string
  role:        'owner' | 'admin' | 'manager' | 'kitchen' | 'driver' | 'staff'
  permissions: string[]
}

const EMPTY_FORM: StaffForm = { email: '', role: 'staff', permissions: [] }

export default function StaffPage() {
  const searchParams = useSearchParams()
  const q    = searchParams.get('q') ?? ''
  const role = searchParams.get('role') ?? ''

  const [staff, setStaff]         = useState<StaffMember[]>([])
  const [loading, setLoading]     = useState(true)
  const [showForm, setShowForm]   = useState(false)
  const [editing, setEditing]     = useState<StaffMember | null>(null)
  const [form, setForm]           = useState<StaffForm>(EMPTY_FORM)
  const [saving, setSaving]       = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null)
  // Set when the invited email already has a customer account; the admin must confirm.
  const [promoteOffer, setPromoteOffer] = useState<{ email: string; customerName: string | null } | null>(null)

  async function fetchStaff() {
    setLoading(true)
    const sp = new URLSearchParams()
    if (q)    sp.set('q', q)
    if (role) sp.set('role', role)
    const res = await fetch(`/api/admin/staff?${sp}`)
    if (res.ok) setStaff(await res.json())
    setLoading(false)
  }

  useEffect(() => {
    // Subscribing to an external system (the API). State is written only from the
    // async callbacks, and a superseded request cannot overwrite a newer one.
    let active = true
    const sp = new URLSearchParams()
    if (q) sp.set('q', q)
    if (role) sp.set('role', role)

    fetch(`/api/admin/staff?${sp}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return
        if (data) setStaff(data)
        setLoading(false)
      })
      .catch(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [q, role])

  function openAdd() {
    setEditing(null); setForm(EMPTY_FORM); setSaveError(''); setPromoteOffer(null); setShowForm(true)
  }

  function openEdit(member: StaffMember) {
    setEditing(member)
    setForm({ email: member.email, role: member.role, permissions: [...member.permissions] })
    setSaveError(''); setPromoteOffer(null); setShowForm(true)
  }

  function togglePermission(key: string) {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(key)
        ? f.permissions.filter((p) => p !== key)
        : [...f.permissions, key],
    }))
  }

  async function handleSave(confirmPromote = false) {
    if (!form.email.trim()) { setSaveError('Email is required'); return }
    setSaving(true); setSaveError('')
    try {
      const body = editing
        ? { role: form.role, permissions: form.permissions }
        : { email: form.email.trim(), role: form.role, permissions: form.permissions, ...(confirmPromote && { confirmPromote: true }) }
      const res = editing
        ? await fetch(`/api/admin/staff/${editing.id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          })
        : await fetch('/api/admin/staff', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          })
      const json = await res.json().catch(() => ({}))
      if (res.status === 409 && json.code === 'EXISTING_CUSTOMER') {
        setPromoteOffer({ email: json.email, customerName: json.customerName ?? null })
        return
      }
      if (!res.ok) { setPromoteOffer(null); setSaveError(json.error ?? 'Save failed'); return }
      await fetchStaff()
      if (json.promoted) toast.success(`${json.email} is now staff. They can sign in with their existing password.`, { duration: 6000 })
      setShowForm(false); setEditing(null); setPromoteOffer(null)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    const res = await fetch(`/api/admin/staff/${deleteTarget.id}`, { method: 'DELETE' })
    if (!res.ok) toast.error((await res.json().catch(() => ({}))).error ?? 'Could not remove this staff member')
    setDeleteTarget(null)
    await fetchStaff()
  }

  const columns: Column<StaffMember>[] = [
    {
      key: 'email',
      label: 'Email',
      render: (member) => (
        <div className="flex items-center gap-2">
          {member.role === 'owner'
            ? <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
            : <Shield className="w-4 h-4 text-zinc-600 shrink-0" />
          }
          <span className="text-white font-medium">{member.email}</span>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      render: (member) => {
        const roleColors: Record<string, string> = {
          owner:   'bg-amber-500/20 text-amber-400',
          admin:   'bg-purple-500/20 text-purple-400',
          manager: 'bg-blue-500/20 text-blue-400',
          kitchen: 'bg-orange-500/20 text-orange-400',
          driver:  'bg-green-500/20 text-green-400',
          staff:   'bg-zinc-700/60 text-zinc-300',
        }
        return (
          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${roleColors[member.role] ?? 'bg-zinc-700/60 text-zinc-300'}`}>
            {member.role}
          </span>
        )
      },
    },
    {
      key: 'permissions',
      label: 'Permissions',
      render: (member) => member.role === 'owner' ? (
        <span className="text-xs text-zinc-500 italic">All permissions</span>
      ) : member.permissions.length === 0 ? (
        <span className="text-xs text-zinc-600">No permissions</span>
      ) : (
        <div className="flex flex-wrap gap-1">
          {member.permissions.slice(0, 4).map((p) => (
            <span key={p} className="px-2 py-0.5 bg-zinc-800 rounded text-xs text-zinc-400">
              {ALL_PERMISSIONS.find((x) => x.key === p)?.label ?? p}
            </span>
          ))}
          {member.permissions.length > 4 && (
            <span className="px-2 py-0.5 bg-zinc-800 rounded text-xs text-zinc-600">
              +{member.permissions.length - 4}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (member) => (
        <div className="flex items-center justify-end gap-2">
          <button onClick={() => openEdit(member)} className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-700 transition-colors">
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setDeleteTarget(member)} className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ]

  const roleFilter: FilterConfig = {
    paramKey: 'role',
    allLabel: 'All Roles',
    options: [
      { label: 'Owner',   value: 'owner' },
      { label: 'Admin',   value: 'admin' },
      { label: 'Manager', value: 'manager' },
      { label: 'Kitchen', value: 'kitchen' },
      { label: 'Driver',  value: 'driver' },
      { label: 'Staff',   value: 'staff' },
    ],
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex">
      <AdminSidebar />

      <main className="flex-1 flex flex-col min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-8 py-5 border-b border-zinc-800 bg-zinc-900/50">
          <div>
            <h1 className="text-xl font-bold text-white">User Control Panel</h1>
            <p className="text-sm text-zinc-500 mt-0.5">Manage staff accounts and page permissions</p>
          </div>
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-brand-red hover:bg-red-600 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            <Plus className="w-4 h-4" />
            Invite Staff
          </button>
        </header>

        <div className="flex-1 min-w-0 px-4 sm:px-8 py-8 overflow-auto">
          <AdminDataTable
            columns={columns}
            data={staff}
            loading={loading}
            searchPlaceholder="Search by email…"
            filters={[roleFilter]}
            emptyIcon={<Shield className="w-12 h-12" />}
            emptyText={q || role ? 'No staff match your filters' : 'No staff accounts yet'}
            keyExtractor={(m) => m.id}
          />
        </div>
      </main>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget) setShowForm(false) }}>
          {/* Constrained to the viewport: a long invite form scrolls inside the panel with
              Cancel / Send Invite pinned in a sticky footer, so they are always reachable. */}
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl w-full max-w-lg shadow-2xl mx-3 sm:mx-auto flex flex-col max-h-[calc(100dvh-1.5rem)]">
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800 shrink-0">
              <h2 className="text-lg font-bold text-white">{editing ? 'Edit Staff Member' : 'Add Staff Member'}</h2>
              <button onClick={() => setShowForm(false)} aria-label="Close" className="h-11 w-11 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4 overflow-y-auto min-h-0 flex-1">
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">Email address *</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => { setPromoteOffer(null); setForm((f) => ({ ...f, email: e.target.value })) }}
                  disabled={!!editing}
                  placeholder="staff@example.com"
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-white text-sm placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-brand-red disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">Role</label>
                <select
                  value={form.role}
                  onChange={(e) => { setPromoteOffer(null); setForm((f) => ({ ...f, role: e.target.value as StaffForm['role'] })) }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-red appearance-none"
                >
                  <option value="staff">Staff (custom permissions)</option>
                  <option value="kitchen">Kitchen</option>
                  <option value="driver">Driver</option>
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner (full access)</option>
                </select>
              </div>

              {form.role !== 'owner' && (
                <div>
                  <label className="block text-sm font-medium text-zinc-400 mb-3">Page Access</label>
                  <div className="space-y-2">
                    {ALL_PERMISSIONS.map((perm) => {
                      // The role holds these whatever is ticked, so they show as on and locked.
                      const always = roleGrants(form.role).includes(perm.key)
                      const enabled = always || form.permissions.includes(perm.key)
                      return (
                        <button
                          key={perm.key}
                          type="button"
                          role="checkbox"
                          aria-checked={enabled}
                          disabled={always}
                          onClick={() => togglePermission(perm.key)}
                          className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-colors ${
                            enabled
                              ? 'bg-brand-red/10 border-brand-red/30'
                              : 'bg-zinc-800/50 border-zinc-700/50 hover:bg-zinc-800'
                          }`}
                        >
                          <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-colors ${
                            enabled ? 'bg-brand-red border-brand-red' : 'border-zinc-600'
                          }`}>
                            {enabled && <Check className="w-3 h-3 text-white" />}
                          </div>
                          <div>
                            <p className={`text-sm font-semibold ${enabled ? 'text-white' : 'text-zinc-400'}`}>
                              {perm.label}
                            </p>
                            <p className="text-xs text-zinc-600">{perm.desc}</p>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {saveError && <p role="alert" className="text-sm text-red-400 break-words">{saveError}</p>}
            </div>

            {promoteOffer && (
              <div role="alertdialog" aria-labelledby="promote-offer-text" className="mx-5 mb-1 rounded-xl border border-brand-red/40 bg-brand-red/10 p-4 shrink-0">
                <p id="promote-offer-text" className="text-sm text-white break-words">
                  This email already has a customer account ({promoteOffer.customerName || promoteOffer.email}). Promote them to{' '}
                  <span className="font-semibold capitalize">{form.role}</span> instead? They will keep their existing password and past orders.
                </p>
                <div className="mt-3 flex flex-col-reverse sm:flex-row gap-2">
                  <button type="button" onClick={() => setPromoteOffer(null)} className="flex-1 min-h-11 px-4 py-2.5 rounded-lg border border-zinc-700 text-sm font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors">
                    Cancel
                  </button>
                  <button type="button" onClick={() => handleSave(true)} disabled={saving} className="flex-1 min-h-11 px-4 py-2.5 rounded-lg bg-brand-red hover:bg-red-600 text-white text-sm font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    Promote to Staff
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-3 px-5 py-4 border-t border-zinc-800 shrink-0">
              <button onClick={() => setShowForm(false)} className="flex-1 px-4 py-3 min-h-11 rounded-lg border border-zinc-700 text-sm font-medium text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors">
                Cancel
              </button>
              <button onClick={() => handleSave()} disabled={saving || !!promoteOffer} className="flex-1 px-4 py-3 min-h-11 rounded-lg bg-brand-red hover:bg-red-600 text-white text-sm font-semibold transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {editing ? 'Save Changes' : 'Send Invite'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h2 className="text-base font-bold text-white mb-2">Remove staff member?</h2>
            <p className="text-sm text-zinc-500 mb-5">{deleteTarget.email} will lose all access immediately.</p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="flex-1 px-4 py-2.5 rounded-lg border border-zinc-700 text-sm font-medium text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors">
                Cancel
              </button>
              <button onClick={handleDelete} className="flex-1 px-4 py-2.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-sm font-semibold transition-colors">
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
