'use client'

// The Deals page, laid out from the Figma frames (desktop deals_desktop.png /
// mobile "Deals — Mobile.png"): a section strip and search on top, then one dark
// panel per section. Inside each panel every category is a split row — the one
// category image on the left, all of that category's deals stacked on the right.
// Nothing is nested a page deep.

import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowUp, Search, X } from 'lucide-react'
import {
  countDeals, dealLines, filterTree, formatPrice,
  type CategoryNode, type DealCard, type SectionNode,
} from '@/lib/deal-storefront'
import { FOCUS_RING } from '@/components/admin/menu-item-editor/constants'
import { isPrivateImageUrl } from '@/lib/image-url'

const sectionAnchor = (id: string) => `section-${id}`

/**
 * The section strip. Every section is always on the page, so a pill jumps to its
 * panel instead of filtering the others away. The active pill follows whichever
 * section is under the strip as the customer scrolls.
 */
function SectionStrip({ sections, activeId, onChange }: {
  sections: SectionNode[]
  activeId: string
  onChange: (section: SectionNode) => void
}) {
  return (
    <div
      role="group"
      aria-label="Jump to a section"
      className="scrollbar-hide -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0"
    >
      {sections.map((section) => {
        const active = section.id === activeId
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => onChange(section)}
            aria-current={active ? 'true' : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-[6px] px-3.5 text-[11px] font-extrabold uppercase tracking-wide text-[#f9f9f9] transition-colors sm:text-xs ${FOCUS_RING} ${
              active ? 'bg-brand-red' : 'bg-[#3b3333] hover:bg-[#4a4040]'
            }`}
          >
            {section.name}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Three density tiers for the deal list, picked by how many deals a category
 * holds. Everything after `md:` is the tier; below that, mobile stays one
 * readable size with the price stacked above Select.
 */
type Tier = { bar: string; heading: string; lines: string; price: string; button: string; body: string }

const TIERS: Tier[] = [
  {
    bar: 'md:px-4 md:py-1.5',
    heading: 'md:text-xl lg:text-2xl',
    lines: 'md:text-sm lg:text-base md:font-medium md:leading-relaxed',
    price: 'md:text-3xl lg:text-4xl',
    button: 'md:mt-2 md:px-5 md:py-2 md:text-base lg:text-lg',
    body: 'md:px-4 md:py-4',
  },
  {
    bar: 'md:px-4 md:py-1.5',
    heading: 'md:text-lg lg:text-xl',
    lines: 'md:text-xs lg:text-sm md:font-medium md:leading-snug',
    price: 'md:text-2xl lg:text-3xl',
    button: 'md:mt-1.5 md:px-4 md:py-1.5 md:text-sm lg:text-base',
    body: 'md:px-4 md:py-3',
  },
  {
    bar: 'md:px-3 md:py-1',
    heading: 'md:text-sm',
    lines: 'md:text-[11px] md:leading-tight',
    price: 'md:text-xl',
    button: 'md:whitespace-nowrap md:px-3 md:py-1 md:text-xs',
    body: 'md:px-3 md:py-1.5',
  },
]

/** 1 deal, 2-3 deals, 4+ deals. */
const tierFor = (count: number) => TIERS[count === 1 ? 0 : count <= 3 ? 1 : 2]

/**
 * One deal: the name on its own #060000 heading bar, then the #171515 body with
 * the recipe lines against a thin left rule and the price and Select on the
 * right. From tier 3 the price moves beside Select so four or five deals fit
 * inside the height of the category image.
 */
function DealItem({ deal, tier }: { deal: DealCard; tier: Tier }) {
  const lines = dealLines(deal)
  const sideBySide = tier === TIERS[2]
  return (
    <li className="overflow-hidden rounded-[2px] bg-[#171515]">
      <Link
        href={`/deals/${deal.id}`}
        className={`group flex flex-col transition-colors hover:bg-white/[0.04] ${FOCUS_RING}`}
      >
        <div className={`bg-[#060000] px-4 py-1.5 ${tier.bar}`}>
          <h3 className={`text-base font-extrabold uppercase tracking-tight text-white ${tier.heading}`}>
            {deal.name}
          </h3>
          {deal.custom_label && deal.custom_label !== deal.name && (
            <p className="mt-0.5 text-sm font-semibold text-[#f4c9c0]">{deal.custom_label}</p>
          )}
        </div>

        <div className={`flex items-center justify-between gap-3 px-4 py-3 ${tier.body}`}>
          {lines.length > 0 ? (
            <ul className={`min-w-0 space-y-0.5 border-l-2 border-zinc-500 pl-2.5 text-xs leading-snug text-zinc-200 sm:text-sm ${tier.lines}`}>
              {lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
          ) : (
            <span />
          )}

          {sideBySide ? (
            <div className="ml-auto flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
              <span className={`text-2xl font-extrabold leading-none tabular-nums text-white ${tier.price}`}>
                {formatPrice(deal.price)}
              </span>
              <span className={`rounded-md bg-[#a20101] px-3.5 py-1.5 text-sm font-bold text-white transition-colors group-hover:bg-red-700 ${tier.button}`}>
                Select +
              </span>
            </div>
          ) : (
            <div className="flex shrink-0 flex-col items-end">
              <span className={`text-2xl font-extrabold leading-none tabular-nums text-white ${tier.price}`}>
                {formatPrice(deal.price)}
              </span>
              <span className={`${sideBySide ? 'mt-1' : 'mt-1.5'} rounded-md bg-[#a20101] px-3.5 py-1.5 text-sm font-bold text-white transition-colors group-hover:bg-red-700 ${tier.button}`}>
                Select +
              </span>
            </div>
          )}
        </div>
      </Link>
    </li>
  )
}

/** Card gap: compact keeps it to 2px so five deals still fit the image height. */
const listGap = (count: number) => (count >= 4 ? 'gap-0.5' : 'gap-1.5')

/**
 * One category row. The category image shows once, whatever the number of
 * deals: mobile stacks it above the list, md and up puts it in the left half,
 * stuck to the top from xl so a long list of deals has no empty space beside it.
 *
 * The deal list picks its density tier from the number of deals, so a
 * single-deal category reads large and a five-deal category stays compact.
 */
function CategoryRow({ category, headerHeight, eager }: { category: CategoryNode; headerHeight: number; eager: boolean }) {
  const tier = tierFor(category.deals.length)
  const [stickyImage, setStickyImage] = useState(false)
  useEffect(() => {
    // The image only sticks from xl; below that the offset would be inert anyway.
    const mq = window.matchMedia('(min-width: 1280px)')
    const update = () => setStickyImage(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 md:flex-row md:items-start md:gap-6 md:py-2">
      {/* Sticky only from xl, offset to sit right below the sticky section bar. */}
      <div
        className={`relative aspect-[740/413] w-full shrink-0 overflow-hidden rounded-[2px] bg-black md:w-1/2 md:self-start ${stickyImage ? 'sticky' : ''}`}
        style={stickyImage ? { top: `${headerHeight + BAR_HEIGHT}px` } : undefined}
      >
        {category.image_url && isPrivateImageUrl(category.image_url) ? (
          // eslint-disable-next-line @next/next/no-img-element -- local storage URLs are rejected by the optimiser (400)
          <img
            src={category.image_url}
            alt={category.name}
            // Only the first category sits above the fold; the rest are deferred so a
            // single page view does not pull every full-size original up front.
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : 'low'}
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : category.image_url ? (
          <Image
            src={category.image_url}
            alt={category.name}
            fill
            sizes="(min-width: 768px) 50vw, 100vw"
            priority={eager}
            loading={eager ? 'eager' : 'lazy'}
            className="object-cover"
          />
        ) : null}
      </div>
      <ul className={`flex min-w-0 flex-1 flex-col ${listGap(category.deals.length)} md:w-1/2`}>
        {category.deals.map((deal) => <DealItem key={deal.id} deal={deal} tier={tier} />)}
      </ul>
    </div>
  )
}

/**
 * Floating shortcut back to the section pills once the customer is well down
 * the page. It sits in the right gutter at the cart pill's bottom offset but
 * stops above it on phones, where the cart spans the middle of the screen.
 */
function BackToTop() {
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > 300)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Back to top"
      className={`fixed bottom-24 right-5 z-40 flex h-11 w-11 items-center justify-center rounded-full bg-[#800000] text-white shadow-lg shadow-black/40 transition-[opacity,background-color] duration-200 hover:bg-[#a20101] sm:bottom-6 ${FOCUS_RING} ${
        shown ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <ArrowUp className="h-5 w-5" aria-hidden="true" />
    </button>
  )
}

/** Fallback when the sticky site header is not on the page. */
const HEADER_FALLBACK = 64
/** Height of the slim sticky section bar (py-1.5 + text-sm), the offset for the image below it. */
const BAR_HEIGHT = 44

/**
 * Tracks the live height of the sticky site header so every sticky element on
 * the deals page docks flush against its real bottom edge, at every breakpoint.
 */
function useHeaderHeight() {
  const [headerHeight, setHeaderHeight] = useState(HEADER_FALLBACK)

  useEffect(() => {
    const header = document.querySelector('header')
    if (!header) return

    const measure = () => {
      // A non-zero offsetHeight means the header is actually rendered.
      if (header.offsetHeight > 0) setHeaderHeight(Math.round(header.getBoundingClientRect().height))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])

  return headerHeight
}

/**
 * One section: its sticky #800000 title bar, then each category as a row
 * separated by a rule. The bar docks flush under the site header.
 */
function SectionPanel({ section, headerHeight, first }: { section: SectionNode; headerHeight: number; first: boolean }) {
  return (
    // overflow-x-clip, not overflow-hidden: any hidden overflow on an ancestor
    // stops the heading below from sticking.
    <section
      id={sectionAnchor(section.id)}
      aria-labelledby={`heading-${section.id}`}
      className="overflow-x-clip rounded-[20px] bg-[#171515]"
      style={{ scrollMarginTop: headerHeight }}
    >
      <h2
        id={`heading-${section.id}`}
        style={{ top: `${headerHeight}px` }}
        className="sticky z-20 bg-[#800000] px-4 py-1.5 font-heading text-sm font-extrabold uppercase tracking-wide text-white shadow-[inset_0_-1px_0_rgba(0,0,0,0.35)] sm:px-5 sm:py-2 sm:text-base"
      >
        {section.name}
      </h2>
      <div className="divide-y divide-zinc-800/80 rounded-b-[20px] px-3 py-4 sm:px-6 sm:py-5">
        {section.categories.map((category, index) => (
          <CategoryRow
            key={category.id}
            category={category}
            headerHeight={headerHeight}
            eager={first && index === 0}
          />
        ))}
      </div>
    </section>
  )
}

export function DealBrowser({ sections }: { sections: SectionNode[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const requestedSection = searchParams.get('section')
  const headerHeight = useHeaderHeight()
  const [activeId, setActiveId] = useState(
    () => (sections.find((s) => s.slug === requestedSection) ?? sections[0])?.id ?? '',
  )

  // Every section stays on the page, stacked; the strip only jumps between them.
  const [query, setQuery] = useState('')

  // A search spans every section, so it shows the whole tree narrowed to matches.
  const searching = query.trim().length > 0
  const shownSections = useMemo(
    () => (searching ? filterTree(sections, query) : sections),
    [searching, sections, query],
  )

  const resultCount = shownSections.reduce((n, s) => n + countDeals(s), 0)

  /** Jump a section's own bar into its sticky dock, and remember it in the URL. */
  function selectSection(section: SectionNode) {
    setActiveId(section.id)
    const params = new URLSearchParams(searchParams.toString())
    params.set('section', section.slug)
    params.delete('category')
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    const panel = document.getElementById(sectionAnchor(section.id))
    // The panel's padding-top is exactly the sticky bar's height, so the bar
    // lands right under the site header instead of scrolling past it.
    const top = panel ? panel.getBoundingClientRect().top + window.scrollY - headerHeight : 0
    window.scrollTo({ top, behavior: 'smooth' })
  }

  // Follow the scroll: the pill for the panel nearest the top of the viewport
  // turns red as the customer reads past it.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const panels = sections
      .map((s) => document.getElementById(sectionAnchor(s.id)))
      .filter((el): el is HTMLElement => Boolean(el))
    if (panels.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActiveId(visible[0].target.id.replace('section-', ''))
      },
      { rootMargin: '-96px 0px -60% 0px', threshold: 0 },
    )
    panels.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [sections])

  if (sections.length === 0) {
    return (
      <div className="rounded-xl border border-white/10 bg-black/40 px-6 py-16 text-center">
        <p className="font-heading text-xl font-extrabold text-white">No deals right now</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
          We are between offers. Browse the full menu and check back soon.
        </p>
        <Link href="/order" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-brand-red px-5 text-sm font-semibold text-white hover:bg-red-600">
          See the menu
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <SectionStrip sections={sections} activeId={activeId} onChange={selectSection} />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search deals..."
          aria-label="Search deals"
          className={`h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 py-2.5 pl-10 pr-10 text-sm text-white placeholder-zinc-500 transition-colors focus:border-brand-red focus:outline-none ${FOCUS_RING}`}
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <p className="sr-only" role="status">
        {searching ? `${resultCount} deals match your search` : `${resultCount} deals shown`}
      </p>

      {shownSections.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-black/40 px-6 py-12 text-center">
          <p className="font-heading text-lg font-extrabold text-white">No deals match &ldquo;{query.trim()}&rdquo;</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-brand-red px-5 text-sm font-semibold text-white hover:bg-red-600"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {shownSections.map((section, index) => (
            <SectionPanel key={section.id} section={section} headerHeight={headerHeight} first={index === 0} />
          ))}
        </div>
      )}

      <BackToTop />
    </div>
  )
}
