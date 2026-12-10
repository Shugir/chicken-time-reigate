import type { Metadata } from 'next'
import ContactPageClient from '@/components/Contact/ContactPageClient'
import { JsonLd } from '@/components/seo/JsonLd'
import { buildFaqSchema } from '@/lib/seo/jsonld'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'
import { toPublicMarketing } from '@/lib/marketing/public'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  const { phone, email } = context.settings
  return pageMetadata(
    {
      path: '/contact',
      title: 'Contact & FAQ',
      description:
        `Get in touch with Chicken Time Reigate${phone ? ` on ${phone}` : ''}${email ? ` or ${email}` : ''}. Opening hours, delivery areas, allergens and ordering questions answered.`,
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

/**
 * Contact page plus the editable FAQ.
 *
 * The FAQ renders visibly here AND as FAQPage structured data, because Google
 * requires the two to match. Marketing settings decide both, so clearing the
 * list removes the section and the schema together.
 */
export default async function ContactPage() {
  const context = await loadSeoContext()
  const faq = context.settings.faq
  const faqSchema = buildFaqSchema(faq)

  return (
    <>
      <JsonLd data={faqSchema} />
      <ContactPageClient faq={faq} socials={toPublicMarketing(context.settings).socials} />
    </>
  )
}
