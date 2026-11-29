import type { Metadata } from 'next'
import Link from 'next/link'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/terms',
      title: 'Terms & Conditions',
      description: 'The terms that apply when you order from Chicken Time Reigate.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#171515] flex flex-col items-center justify-center px-4 py-16">
      <div className="max-w-md w-full text-center">
        <h1 className="font-heading font-black text-white mb-3">Terms of Service</h1>
        <p className="text-base mb-8">
          Our full terms of service are coming soon. By using Chicken Time Reigate, you agree to
          our standard food ordering terms. Contact us if you have any questions.
        </p>
        <Link href="/" className="font-bold text-sm hover:underline">
          ← Back to home
        </Link>
      </div>
    </div>
  )
}
