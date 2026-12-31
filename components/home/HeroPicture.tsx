'use client'

import { useState } from 'react'
import Image from 'next/image'
import { DEFAULT_HERO, type HeroImage } from '@/lib/homepage/hero'
import { isPrivateImageUrl } from '@/lib/image-url'

/** The hero's background photo. If an uploaded one will not load, the default takes its place. */
export function HeroPicture({ image }: { image: HeroImage }) {
  const [failed, setFailed] = useState(false)
  const shown = failed ? DEFAULT_HERO : image
  return (
    <Image
      key={shown.src}
      src={shown.src}
      alt={shown.alt}
      fill
      priority
      sizes={shown.sizes}
      className="object-cover object-center"
      unoptimized={isPrivateImageUrl(shown.src)}
      onError={() => setFailed(true)}
      // It may have failed before React was ready to hear about it.
      ref={(el) => { if (el?.complete && el.naturalWidth === 0 && el.currentSrc) setFailed(true) }}
    />
  )
}
