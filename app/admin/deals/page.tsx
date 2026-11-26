'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { FOCUS_RING } from '@/components/admin/menu-item-editor/constants'
import { CatalogForm, DeleteModal, SortButtons, type CatalogKind, type DeleteConflict } from '@/components/admin/deal-editor/catalog'
import { TYPE_LABELS, type Deal, type DealCategory, type DealSection, type DealType } from '@/components/admin/deal-editor/shared'

type Tab = 'sections' | 'categories' | 'deals'

const TABS: { id: Tab; label: string }[] = [
  { id: 'sections', label: 'Sections' },
  { id: 'categories', label: 'Categories' },
  { id: 'deals', label: 'Deals' },
]

/**
 * The "New Deal" type picker. Rendered in a portal and positioned from the
 * button's own rectangle: the page's <main> is a scroll container that paints
 * below the fixed sidebar, so an in-flow dropdown was being clipped by it.
 */
function NewDealMenu() {
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const open = pos !== null

  const toggle = () => {
    if (open) return setPos(null)
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const width = 224 // w-56
    // On md+ the fixed sidebar overlays the page, so keep the menu to its right.
    // Below md there is no sidebar and the viewport edge is the only limit.
    const sidebarRight = window.matchMedia('(min-width: 48rem)').matches ? 240 : 8
    const left = Math.max(sidebarRight, Math.min(r.left, window.innerWidth - width - 8))
    setPos({ top: r.bottom + 4, left })
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) setPos(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPos(null); btnRef.current?.focus() } }
    const onScrollOrResize = () => setPos(null)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
        className={`min-h-11 flex items-center gap-2 bg-brand-red hover:bg-brand-red/80 text-white text-sm font-semibold px-4 py-2.5 rounded-xl ${FOCUS_RING}`}
      >
        <Plus className="w-4 h-4" /> New Deal
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label="New deal type"
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: 224, zIndex: 9999 }}
          className="bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl overflow-hidden"
        >
          {(Object.keys(TYPE_LABELS) as DealType[]).map((t) => (
            <Link
              key={t}
              role="menuitem"
              href={`/admin/deals/new?type=${t}`}
              onClick={() => setPos(null)}
              className="block w-full text-left px-4 py-3 text-sm text-zinc-300 hover:bg-zinc-800"
            >
              {TYPE_LABELS[t]}
            </Link>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

export default function DealsAdminPage() {
  const [tab, setTab] = useState<Tab>('deals')
  const [deals, setDeals] = useState<Deal[]>([])
  const [sections, setSections] = useState<DealSection[]>([])
  const [categories, setCategories] = useState<DealCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [sectionFilter, setSectionFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [conflict, setConflict] = useState<{ kind: CatalogKind; id: string; data: DeleteConflict } | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    const json = (r: Response) => (r.ok ? r.json() : [])
    const [d, s, c] = await Promise.all([
      fetch('/api/admin/deals').then(json),
      fetch('/api/admin/deal-sections').then(json),
      fetch('/api/admin/deal-categories').then(json),
    ])
    return {
      deals: Array.isArray(d) ? d : [],
      sections: Array.isArray(s) ? s : [],
      categories: Array.isArray(c) ? c : [],
    }
  }, [])

  // Fetch on mount; state moves only from the async callback, never the effect body.
  useEffect(() => {
    let cancelled = false
    load().then((data) => {
      if (cancelled) return
      setDeals(data.deals)
      setSections(data.sections)
      setCategories(data.categories)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [load])

  /** Re-reads after a mutation. Runs from event handlers, so it updates state directly. */
  const refresh = useCallback(() => {
    load().then((data) => {
      setDeals(data.deals)
      setSections(data.sections)
      setCategories(data.categories)
    })
  }, [load])

  const sectionName = (id?: string | null) => sections.find((s) => s.id === id)?.name
  const categoryName = (id?: string | null) => categories.find((c) => c.id === id)?.name

  const query = search.trim().toLowerCase()

  const shownSections = useMemo(
    () => sections.filter((s) => !query || s.name.toLowerCase().includes(query)),
    [sections, query],
  )

  const shownCategories = useMemo(
    () => categories
      .filter((c) => !sectionFilter || c.section_id === sectionFilter)
      .filter((c) => !query || c.name.toLowerCase().includes(query)),
    [categories, sectionFilter, query],
  )

  const shownDeals = useMemo(
    () => deals
      .filter((d) => !sectionFilter || d.section_id === sectionFilter)
      .filter((d) => !categoryFilter || d.category_id === categoryFilter)
      .filter((d) => !query || d.name.toLowerCase().includes(query)),
    [deals, sectionFilter, categoryFilter, query],
  )

  // Categories offered in the deal filter narrow to the chosen section.
  const filterCategories = useMemo(
    () => (sectionFilter ? categories.filter((c) => c.section_id === sectionFilter) : categories),
    [categories, sectionFilter],
  )

  async function toggle(kind: Tab, id: string, is_active: boolean) {
    const path = kind === 'deals' ? 'deals' : kind === 'sections' ? 'deal-sections' : 'deal-categories'
    const res = await fetch(`/api/admin/${path}/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active }),
    })
    if (res.ok) refresh()
  }

  async function remove(kind: CatalogKind, id: string) {
    const path = kind === 'sections' ? 'deal-sections' : 'deal-categories'
    const res = await fetch(`/api/admin/${path}/${id}`, { method: 'DELETE' })
    if (res.status === 409) {
      setConflict({ kind, id, data: await res.json() })
      return
    }
    if (res.ok) refresh()
  }

  async function confirmCascade() {
    if (!conflict) return
    setDeleting(true)
    const path = conflict.kind === 'sections' ? 'deal-sections' : 'deal-categories'
    await fetch(`/api/admin/${path}/${conflict.id}?cascade=true`, { method: 'DELETE' })
    setDeleting(false)
    setConflict(null)
    refresh()
  }

  async function removeDeal(id: string) {
    if (!confirm('Delete this deal? This cannot be undone.')) return
    const res = await fetch(`/api/admin/deals/${id}`, { method: 'DELETE' })
    if (res.ok) refresh()
  }

  const toggleCls = (on: boolean) => `relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-brand-red' : 'bg-zinc-700'}`

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] md:h-screen bg-zinc-950 text-white overflow-hidden">
      <AdminSidebar />
      <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-5xl">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <h1 className="text-2xl font-bold text-white mb-1">Deals</h1>
              <p className="text-zinc-400 text-sm">Sections hold categories; categories hold deals. BOGO and order discounts apply automatically.</p>
            </div>
            {tab === 'deals' && <NewDealMenu />}
          </div>

          {/* Tabs */}
          <div role="tablist" aria-label="Deal management" className="flex gap-1 border-b border-zinc-800 mb-4">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`min-h-11 px-4 text-sm font-semibold border-b-2 -mb-px transition-colors ${tab === t.id ? 'border-brand-red text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300'} ${FOCUS_RING}`}
              >
                {t.label}
                <span className="ml-2 text-xs text-zinc-600">
                  {t.id === 'sections' ? sections.length : t.id === 'categories' ? categories.length : deals.length}
                </span>
              </button>
            ))}
          </div>

          {/* Search + filters */}
          <div className="flex flex-wrap gap-2 mb-4">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search..."
                aria-label="Search"
                className="w-full h-11 pl-9 pr-3 bg-zinc-900 border border-zinc-800 rounded-xl text-sm text-white placeholder:text-zinc-600"
              />
            </div>
            {tab !== 'sections' && (
              <select
                value={sectionFilter}
                onChange={(e) => { setSectionFilter(e.target.value); setCategoryFilter('') }}
                aria-label="Filter by section"
                className="h-11 px-3 bg-zinc-900 border border-zinc-800 rounded-xl text-sm text-white"
              >
                <option value="">All sections</option>
                {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            {tab === 'deals' && (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="h-11 px-3 bg-zinc-900 border border-zinc-800 rounded-xl text-sm text-white"
              >
                <option value="">All categories</option>
                {filterCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>

          {loading ? (
            <div className="text-zinc-500 text-sm">Loading...</div>
          ) : tab === 'sections' ? (
            <div className="space-y-3">
              <CatalogForm
                kind="sections"
                sections={sections}
                afterSave={refresh}
                nextSortOrder={sections.reduce((max, s) => Math.max(max, s.sort_order), 0) + 1}
              />
              {shownSections.length === 0 ? (
                <p className="text-zinc-500 text-sm pt-4">No sections yet - create one above.</p>
              ) : (
                <ul className="space-y-2 pt-4">
                  {shownSections.map((s, i) => (
                    <li key={s.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 flex items-center gap-3">
                      <SortButtons kind="sections" items={shownSections} index={i} onDone={refresh} />
                      <div className="min-w-0 flex-1">
                        <p className="text-white font-medium text-sm truncate">{s.name}</p>
                        <p className="text-xs text-zinc-500">
                          {categories.filter((c) => c.section_id === s.id).length} categories &middot; /{s.slug}
                        </p>
                      </div>
                      <button onClick={() => toggle('sections', s.id, !s.is_active)} role="switch" aria-checked={s.is_active} aria-label={`${s.name} active`} className={toggleCls(s.is_active)}>
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${s.is_active ? 'translate-x-6' : 'translate-x-1'}`} />
                      </button>
                      <Link href={`/admin/deal-sections/${s.id}`} aria-label={`Edit ${s.name}`} className="w-11 h-11 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800">
                        <Pencil className="w-4 h-4" />
                      </Link>
                      <button onClick={() => remove('sections', s.id)} aria-label={`Delete ${s.name}`} className="w-11 h-11 flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : tab === 'categories' ? (
            <div className="space-y-3">
              {sections.length === 0 ? (
                <p className="text-zinc-500 text-sm">Create a section first - every category belongs to one.</p>
              ) : (
                <CatalogForm
                  kind="categories"
                  sections={sections}
                  afterSave={refresh}
                  nextSortOrder={categories.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1}
                />
              )}
              <ul className="space-y-2 pt-4">
                {shownCategories.map((c, i) => (
                  <li key={c.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 flex items-center gap-3">
                    <SortButtons kind="categories" items={shownCategories} index={i} onDone={refresh} />
                    <div className="min-w-0 flex-1">
                      <p className="text-white font-medium text-sm truncate">{c.name}</p>
                      <p className="text-xs text-zinc-500">
                        {sectionName(c.section_id)} &middot; {deals.filter((d) => d.category_id === c.id).length} deals
                      </p>
                    </div>
                    <button onClick={() => toggle('categories', c.id, !c.is_active)} role="switch" aria-checked={c.is_active} aria-label={`${c.name} active`} className={toggleCls(c.is_active)}>
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${c.is_active ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                    <Link href={`/admin/deal-categories/${c.id}`} aria-label={`Edit ${c.name}`} className="w-11 h-11 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800">
                      <Pencil className="w-4 h-4" />
                    </Link>
                    <button onClick={() => remove('categories', c.id)} aria-label={`Delete ${c.name}`} className="w-11 h-11 flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
                {shownCategories.length === 0 && <p className="text-zinc-500 text-sm">No categories match.</p>}
              </ul>
            </div>
          ) : (
            <ul className="space-y-3">
              {shownDeals.map((deal) => {
                const unassigned = !deal.category_id
                return (
                  <li key={deal.id} className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-xs font-bold uppercase tracking-wider text-brand-red px-2 py-0.5 bg-brand-red/10 rounded">
                          {TYPE_LABELS[deal.type]}
                        </span>
                        {unassigned && (
                          <span className="text-xs font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 rounded-full px-2 py-0.5">
                            Unassigned
                          </span>
                        )}
                        {!deal.is_active && <span className="text-xs text-zinc-600">inactive</span>}
                      </div>
                      <p className="text-white font-medium text-sm">{deal.name}</p>
                      <p className="text-xs text-zinc-500">
                        {unassigned
                          ? 'Not in a section yet - edit it to file it under a category.'
                          : `${sectionName(deal.section_id) ?? '-'} › ${categoryName(deal.category_id) ?? '-'}${deal.price != null ? ` · £${Number(deal.price).toFixed(2)}` : ''}`}
                      </p>
                    </div>
                    <Link href={`/admin/deals/${deal.id}`} aria-label={`Edit ${deal.name}`} className="w-11 h-11 flex items-center justify-center rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800">
                      <Pencil className="w-4 h-4" />
                    </Link>
                    <button onClick={() => removeDeal(deal.id)} aria-label={`Delete ${deal.name}`} className="w-11 h-11 flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-zinc-800">
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => toggle('deals', deal.id, !deal.is_active)} role="switch" aria-checked={deal.is_active} aria-label={`${deal.name} active`} className={toggleCls(deal.is_active)}>
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${deal.is_active ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </li>
                )
              })}
              {shownDeals.length === 0 && <p className="text-zinc-500 text-sm">No deals match.</p>}
            </ul>
          )}
        </div>
      </main>

      {conflict && (
        <DeleteModal
          conflict={conflict.data}
          busy={deleting}
          onCancel={() => setConflict(null)}
          onConfirm={confirmCascade}
        />
      )}
    </div>
  )
}
