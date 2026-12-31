import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import '@fontsource-variable/oswald'
import { HomeHero } from '@/components/home/HomeHero'
import { DEFAULT_BRAND_LOGO } from '@/lib/brand-logo'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { heroImage } from '@/lib/homepage/hero'
import { heroUrl } from '@/lib/homepage/server'
import { DESIGN_PAGE_PERMISSION } from '@/lib/staff/promote'

export const metadata: Metadata = { title: 'Homepage preview', robots: { index: false, follow: false } }

/** The real hero, under a stand-in for the site header, with a picture that is not live yet. Shown in frames on /admin/design/homepage. */
export default async function HomePreviewPage({ searchParams }: { searchParams: Promise<{ image?: string | string[] }> }) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, DESIGN_PAGE_PERMISSION)) notFound()

  const { image } = await searchParams
  return (
    // The same wrapper as app/page.tsx, so the text looks as it does on the homepage.
    <div className="[--font-oswald:'Oswald Variable'] h-dvh overflow-hidden bg-[#0A0A0A] text-white">
      <div className="flex h-16 items-center bg-brand-dark px-3 sm:px-6">
        <Image src={DEFAULT_BRAND_LOGO} alt="" width={700} height={150} className="h-8 w-auto sm:h-14" />
      </div>
      <HomeHero image={heroImage(typeof image === 'string' ? image : null, heroUrl)} />
    </div>
  )
}
