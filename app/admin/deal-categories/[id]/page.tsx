'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { FOCUS_RING } from '@/components/admin/menu-item-editor/constants'
import { CatalogForm } from '@/components/admin/deal-editor/catalog'
import type { DealCategory, DealSection } from '@/components/admin/deal-editor/shared'

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-zinc-950 text-white flex">
      <AdminSidebar />
      <main className="flex-1 min-w-0 px-4 sm:px-8 py-6">
        <nav aria-label="Breadcrumb" className="mb-4">
          <ol className="flex items-center gap-1.5 text-xs text-zinc-400">
            <li>
              <Link href="/admin/deals" className={`inline-flex items-center gap-1 rounded hover:text-white ${FOCUS_RING}`}>
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" /> Deals
              </Link>
            </li>
            <li aria-hidden="true">›</li>
            <li className="text-zinc-300">{title}</li>
          </ol>
        </nav>
        <h1 className="text-xl font-bold text-white mb-5">{title}</h1>
        {children}
      </main>
    </div>
  )
}

export default function EditDealCategoryPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  const [category, setCategory] = useState<DealCategory | null>(null)
  const [sections, setSections] = useState<DealSection[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    params.then(({ id }) =>
      Promise.all([
        fetch(`/api/admin/deal-categories/${id}`),
        fetch('/api/admin/deal-sections'),
      ]).then(async ([c, s]) => {
        if (!c.ok) throw new Error('missing')
        setCategory(await c.json())
        const list = await s.json()
        setSections(Array.isArray(list) ? list : [])
      }).catch(() => setFailed(true)),
    )
  }, [params])

  if (failed) {
    return (
      <Shell title="Category not found">
        <p className="text-sm text-zinc-400">This category no longer exists.</p>
        <Link href="/admin/deals" className={`inline-flex items-center mt-4 h-11 px-4 rounded-xl bg-zinc-800 text-sm text-white hover:bg-zinc-700 ${FOCUS_RING}`}>
          Back to Deals
        </Link>
      </Shell>
    )
  }

  if (!category || !sections) {
    return (
      <Shell title="Edit category">
        <div className="h-64 max-w-xl rounded-2xl bg-zinc-900 border border-zinc-800 animate-pulse" aria-busy="true" />
      </Shell>
    )
  }

  return (
    <Shell title={`Edit ${category.name}`}>
      <CatalogForm kind="categories" initial={category} sections={sections} afterSave={() => router.push('/admin/deals')} />
    </Shell>
  )
}
