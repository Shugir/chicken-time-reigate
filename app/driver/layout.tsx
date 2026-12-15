import type { ReactNode } from 'react'
import type { Metadata } from 'next'
import { pwaLayoutMetadata } from '@/lib/pwa/layout-metadata'

/** CT Driver: its own manifest (scope /driver). Access is still checked by each page and its APIs. */
export function generateMetadata(): Promise<Metadata> {
  return pwaLayoutMetadata('driver')
}

export default function DriverLayout({ children }: { children: ReactNode }) {
  return children
}
