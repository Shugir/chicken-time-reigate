import type { Metadata } from 'next'
import Link from 'next/link'
// Self-hosted Oswald: the woff2 ships in node_modules, so nothing is fetched from
// fonts.googleapis.com at dev or build time.
import '@fontsource-variable/oswald'
import { ChevronRight, Flame, Leaf, Truck } from 'lucide-react'
import { loadSeoContextCached, pageMetadata } from '@/lib/seo/page-seo'
import { getHomeHero, getHomeProducts } from '@/lib/homepage/server'
import { HomeHero } from '@/components/home/HomeHero'
import { PopularProducts } from '@/components/home/PopularProducts'

/** Title and description from SEO, AEO & GEO → SEO meta tags, with these as the fallback. */
export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(
    {
      path: '/',
      title: 'New Chicken Time | Fried Chicken Delivery in Reigate',
      description: 'Fresh, crispy chicken delivered fast in Reigate. Order burgers, wings, sides and drinks online for delivery or collection.',
    },
    await loadSeoContextCached(),
  )
}

const oswald = { variable: "[--font-oswald:'Oswald Variable']" }

// ─── Data ─────────────────────────────────────────────────────────────────────

const REASONS = [
  {
    Icon: Leaf,
    number: '01',
    title: 'FRESH EVERY DAY',
    body: 'Whole birds arrive each morning. Nothing frozen, nothing reheated — every piece cut and coated to order.',
  },
  {
    Icon: Flame,
    number: '02',
    title: 'COOKED TO ORDER',
    body: "We cook when you order. Not a minute before. That crunch you hear when you open the box? That's proof.",
  },
  {
    Icon: Truck,
    number: '03',
    title: '25 MIN DELIVERY',
    body: 'Fast across Reigate, every time. Free delivery on orders over £20. No cold food. No excuses.',
  },
]

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function LandingPage() {
  const [hero, products] = await Promise.all([getHomeHero(), getHomeProducts()])
  return (
    <div className={`${oswald.variable} bg-[#0A0A0A] text-white`}>

      {/* Page-scoped keyframes */}
      <style>{`
        @keyframes marquee-scroll {
          from { transform: translateX(0); }
          to   { transform: translateX(-50%); }
        }
        .marquee-track  { animation: marquee-scroll 24s linear infinite; }
      `}</style>

      <HomeHero image={hero} />

      {/* ── MARQUEE ─────────────────────────────────────────────────── */}
      <div className="bg-brand-red py-3.5 overflow-hidden" aria-hidden>
        <div className="marquee-track flex whitespace-nowrap select-none">
          {[0, 1].map((i) => (
            <span key={i} className="flex shrink-0 items-center">
              {['FRESH DAILY', '·', 'COOKED TO ORDER', '·', 'FREE DELIVERY OVER £20', '·', "REIGATE'S FINEST", '·', 'EST. 2018', '·', 'CRISPY EVERY TIME', '·'].map((text, j) => (
                <span
                  key={j}
                  className={`px-5 text-sm font-black ${text === '·' ? 'text-red-300/60' : 'text-white'}`}
                  style={{ fontFamily: 'var(--font-oswald)', letterSpacing: text === '·' ? '0' : '0.14em' }}
                >
                  {text}
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      {/* ── WHY CHOOSE US ────────────────────────────────────────────── */}
      <section className="bg-[#0D0D0D] py-28 px-6">
        <div className="max-w-6xl mx-auto">

          <div className="mb-16">
            <p className="text-brand-red text-[10px] font-bold tracking-[0.55em] uppercase mb-6">Why Choose Us</p>
            <h2
              className="text-white"
              style={{
                fontFamily: 'var(--font-oswald)',
                fontSize: 'clamp(42px, 8vw, 96px)',
                fontWeight: 700,
                letterSpacing: '-0.025em',
                lineHeight: 0.92,
              }}
            >
              NO SHORTCUTS.<br />
              <span className="text-brand-red">EVER.</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 border border-white/[0.08] rounded-2xl overflow-hidden">
            {REASONS.map(({ Icon, number, title, body }, i) => (
              <div
                key={number}
                className={`relative p-10 group hover:bg-white/[0.025] transition-colors duration-300 ${
                  i < 2 ? 'border-b md:border-b-0 md:border-r border-white/[0.08]' : ''
                }`}
              >
                <div className="absolute bottom-0 left-0 right-0 h-px bg-brand-red/0 group-hover:bg-brand-red/40 transition-colors duration-300" />
                <div className="flex items-start justify-between mb-8">
                  <div className="w-11 h-11 rounded-xl bg-brand-red/10 flex items-center justify-center">
                    <Icon size={20} className="text-brand-red" />
                  </div>
                  <span
                    className="text-white/[0.06] select-none leading-none"
                    style={{ fontFamily: 'var(--font-oswald)', fontSize: '56px', fontWeight: 700 }}
                  >
                    {number}
                  </span>
                </div>
                <h3
                  className="text-white mb-4"
                  style={{ fontFamily: 'var(--font-oswald)', fontSize: '20px', fontWeight: 700, letterSpacing: '0.08em' }}
                >
                  {title}
                </h3>
                <p className="text-gray-500 text-sm leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {products.length > 0 && <PopularProducts products={products} />}

      {/* ── FINAL CTA ────────────────────────────────────────────────── */}
      <section className="relative bg-brand-red py-28 px-6 overflow-hidden text-center">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage: 'repeating-linear-gradient(45deg, #000, #000 1px, transparent 1px, transparent 30px)',
          }}
        />
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden select-none" aria-hidden>
          <span
            style={{
              fontFamily: 'var(--font-oswald)',
              fontSize: 'clamp(130px, 32vw, 400px)',
              fontWeight: 700,
              color: 'rgba(0,0,0,0.14)',
              letterSpacing: '-0.04em',
              lineHeight: 1,
            }}
          >
            ORDER
          </span>
        </div>

        <div className="relative z-10 max-w-2xl mx-auto">
          <h2
            className="text-white"
            style={{
              fontFamily: 'var(--font-oswald)',
              fontSize: 'clamp(56px, 14vw, 140px)',
              fontWeight: 700,
              letterSpacing: '-0.03em',
              lineHeight: 0.9,
            }}
          >
            HUNGRY?
          </h2>
          <p className="text-white/65 text-lg mt-5 mb-12">
            Order online. Collect or delivered. Always fresh, always crispy.
          </p>
          <Link
            href="/order"
            className="inline-flex items-center gap-3 bg-white hover:bg-gray-100 active:bg-gray-200 text-brand-red font-black px-14 py-5 rounded-xl transition-colors shadow-2xl shadow-red-900/40"
            style={{ fontFamily: 'var(--font-oswald)', fontSize: '22px', letterSpacing: '0.1em' }}
          >
            ORDER NOW <ChevronRight size={22} />
          </Link>
          <p className="text-white/40 text-[10px] uppercase tracking-[0.4em] mt-8 font-bold">
            Free delivery over £20 · Est. 25–35 min · Reigate
          </p>
        </div>
      </section>

    </div>
  )
}
