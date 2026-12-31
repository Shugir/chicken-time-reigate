import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import type { HeroImage } from '@/lib/homepage/hero'
import { HeroPicture } from './HeroPicture'

/**
 * The homepage hero, also shown in the admin's preview. Its height is what the picture size
 * rules in lib/homepage/hero.ts are worked out from: change them together.
 */
export function HomeHero({ image }: { image: HeroImage }) {
  return (
    <section className="relative h-[calc(100dvh-4rem)] flex flex-col items-center justify-center overflow-hidden">
      <style>{`
        @keyframes pulse-glow {
          0%, 100% { box-shadow: 0 0 0 0 rgba(228,0,43,0.7), 0 0 30px rgba(228,0,43,0.15); }
          50%       { box-shadow: 0 0 0 16px rgba(228,0,43,0), 0 0 60px rgba(228,0,43,0.35); }
        }
        .pulse-btn { animation: pulse-glow 2.6s ease-in-out infinite; }
      `}</style>

      {/* Background food photo */}
      <HeroPicture key={image.src} image={image} />

      {/* Dark charcoal gradient overlay — heavier at bottom so text pops */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0A] via-black/65 to-black/30" />

      {/* Shade behind the text, so it reads over the logo and food. The sides stay bright. */}
      <div
        className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-full min-w-[52rem] pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 50% 75% at 50% 45%, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0.6) 50%, transparent 100%)',
        }}
      />

      {/* Subtle red heat glow from bottom */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 100% 50% at 50% 120%, rgba(228,0,43,0.22) 0%, transparent 70%)',
        }}
      />

      {/* Main content */}
      <div className="relative z-10 max-w-5xl mx-auto px-6 text-center">

        {/* Overline */}
        <p className="text-brand-red text-[11px] font-bold tracking-[0.55em] uppercase mb-5">
          Reigate · Est. 2018 · Open Now
        </p>

        {/* Main headline */}
        <h1
          className="text-white"
          style={{
            fontFamily: 'var(--font-oswald)',
            fontSize: 'clamp(48px, 9vw, 110px)',
            fontWeight: 700,
            letterSpacing: '-0.03em',
            lineHeight: 0.9,
          }}
        >
          THE BEST<br />
          <span className="text-brand-red">CRISPY CHICKEN</span><br />
          IN REIGATE.
        </h1>

        {/* Divider */}
        <div className="w-16 h-[3px] bg-brand-red mx-auto mt-6 mb-5" />

        {/* Subtitle */}
        <p className="text-white/70 text-lg md:text-xl max-w-md mx-auto leading-relaxed">
          Fresh birds. Secret coating. Cooked the moment you order.
        </p>

        {/* CTA */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-8">
          <Link
            href="/order"
            className="pulse-btn group flex items-center gap-3 bg-brand-red hover:bg-red-700 active:bg-red-800 text-white font-black px-12 py-5 rounded-xl transition-colors"
            style={{ fontFamily: 'var(--font-oswald)', fontSize: '22px', letterSpacing: '0.1em' }}
          >
            ORDER NOW
            <ChevronRight size={24} className="group-hover:translate-x-1 transition-transform" />
          </Link>
          <Link
            href="/about"
            className="text-white/50 hover:text-white text-xs font-bold uppercase tracking-[0.25em] hover:underline underline-offset-4 transition-colors"
          >
            Our Story →
          </Link>
        </div>

        {/* Trust row */}
        <div className="flex items-center justify-center gap-10 mt-8">
          {[
            { val: '4.9★', label: 'Avg Rating' },
            { val: '50K+', label: 'Orders Served' },
            { val: '25min', label: 'Est. Delivery' },
          ].map(({ val, label }) => (
            <div key={label} className="text-center">
              <div
                className="text-brand-yellow"
                style={{ fontFamily: 'var(--font-oswald)', fontSize: '30px', fontWeight: 700, lineHeight: 1 }}
              >
                {val}
              </div>
              <p className="text-white/40 text-[10px] uppercase tracking-[0.3em] font-bold mt-1.5">{label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Scroll cue */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 text-white/30">
        <span className="text-[9px] tracking-[0.45em] uppercase font-bold">Scroll</span>
        <div className="w-px h-10 bg-gradient-to-b from-white/30 to-transparent" />
      </div>
    </section>
  )
}
