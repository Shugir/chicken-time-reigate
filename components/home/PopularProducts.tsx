import Image from 'next/image'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { DEFAULT_BRAND_MARK } from '@/lib/brand-logo'
import type { HomeCard } from '@/lib/homepage/products'
import { isPrivateImageUrl } from '@/lib/image-url'

/** The homepage row of menu items. Staff choose them in Design Page > HomePage. */
export function PopularProducts({ products }: { products: HomeCard[] }) {
  return (
    <section className="bg-gray-50 py-28 px-6">
      <div className="max-w-6xl mx-auto">

        <div className="flex items-end justify-between gap-4 mb-14">
          <div>
            <p className="text-brand-red text-[10px] font-bold tracking-[0.55em] uppercase mb-6">Fan Favourites</p>
            <h2
              className="text-brand-dark"
              style={{
                fontFamily: 'var(--font-oswald)',
                fontSize: 'clamp(38px, 7vw, 80px)',
                fontWeight: 700,
                letterSpacing: '-0.025em',
                lineHeight: 0.92,
              }}
            >
              WHAT REIGATE<br />
              <span className="text-brand-red">CAN&apos;T STOP ORDERING.</span>
            </h2>
          </div>
          <Link
            href="/order"
            className="hidden md:flex shrink-0 items-center gap-2 border-2 border-brand-dark/20 hover:border-brand-red text-gray-500 hover:text-brand-red text-xs font-black px-5 py-3 rounded-xl transition-all duration-200"
            style={{ fontFamily: 'var(--font-oswald)', letterSpacing: '0.1em' }}
          >
            FULL MENU <ChevronRight size={15} />
          </Link>
        </div>

        {/* Horizontal scroll carousel — white cards */}
        <div className="flex gap-5 overflow-x-auto pb-4 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none]">
          {products.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              className="flex flex-col snap-start shrink-0 w-[280px] md:w-72 bg-white border border-gray-100 hover:border-brand-red/30 rounded-2xl overflow-hidden group transition-all duration-300 hover:-translate-y-2 hover:shadow-2xl hover:shadow-gray-300/60 shadow-md"
            >
              {/* Food photo */}
              <div className="relative h-52 shrink-0 overflow-hidden bg-gray-100">
                {item.image ? (
                  <Image
                    src={item.image}
                    alt={item.name}
                    fill
                    sizes="(max-width: 640px) 280px, 288px"
                    className="object-cover transition-transform duration-500 group-hover:scale-110"
                    unoptimized={isPrivateImageUrl(item.image)}
                  />
                ) : (
                  // No photo yet: the shop's mark, never a picture of some other food.
                  <Image src={DEFAULT_BRAND_MARK} alt="" fill sizes="288px" className="object-contain p-10 opacity-60" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
                {item.badge && (
                  <span
                    className={`absolute top-3 left-3 ${item.badge === 'HOT' ? 'bg-brand-red' : 'bg-amber-500'} text-white text-[10px] font-black px-2.5 py-1 rounded-full z-10`}
                    style={{ fontFamily: 'var(--font-oswald)', letterSpacing: '0.12em' }}
                  >
                    {item.badge}
                  </span>
                )}
              </div>

              {/* Info */}
              <div className="flex flex-1 flex-col p-5">
                <h3
                  className="text-brand-dark mb-2"
                  style={{ fontFamily: 'var(--font-oswald)', fontSize: '18px', fontWeight: 700, letterSpacing: '0.02em' }}
                >
                  {item.name}
                </h3>
                <p className="text-gray-400 text-xs leading-relaxed mb-5 line-clamp-2">{item.description}</p>
                <div className="mt-auto flex items-center justify-between">
                  <span
                    className="text-brand-dark tabular-nums"
                    style={{ fontFamily: 'var(--font-oswald)', fontSize: '24px', fontWeight: 700 }}
                  >
                    £{item.price.toFixed(2)}
                  </span>
                  <span
                    className="flex items-center gap-1 text-brand-red text-[11px] font-black group-hover:gap-2 transition-all"
                    style={{ fontFamily: 'var(--font-oswald)', letterSpacing: '0.1em' }}
                  >
                    ORDER <ChevronRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-8 flex md:hidden justify-center">
          <Link
            href="/order"
            className="flex items-center gap-2 border-2 border-gray-300 hover:border-brand-red text-gray-500 hover:text-brand-red text-xs font-black px-6 py-3 rounded-xl transition-all"
            style={{ fontFamily: 'var(--font-oswald)', letterSpacing: '0.1em' }}
          >
            SEE FULL MENU <ChevronRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  )
}
