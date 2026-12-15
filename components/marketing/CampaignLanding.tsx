'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'

/** Branded campaign card. People are moved on to the offer straight away; crawlers stay on the card. */
export function CampaignLanding({ title, description, image, href }: {
  title: string; description: string; image: string | null; href: string
}) {
  const router = useRouter()
  useEffect(() => {
    router.replace(href)
  }, [router, href])

  return (
    <section className="flex min-h-[70vh] items-center justify-center bg-[#0f0d0d] px-4 py-10">
      <article className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#171515] text-white shadow-2xl">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- campaign images live on Supabase storage hosts
          <img src={image} alt="" className="block aspect-[1.91/1] w-full object-cover bg-zinc-800" />
        ) : (
          <div className="aspect-[1.91/1] w-full bg-gradient-to-br from-[#800000] to-[#E4002B]" aria-hidden="true" />
        )}
        <div className="space-y-3 p-5 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Chicken Time Reigate</p>
          <h1 className="font-heading text-2xl font-bold leading-tight break-words">{title}</h1>
          <p className="text-sm text-zinc-300 break-words">{description}</p>
          <Link href={href} replace
            className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#E4002B] px-5 text-base font-bold text-white hover:bg-[#c00025] focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#171515]">
            View Offer Now <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </article>
    </section>
  )
}
