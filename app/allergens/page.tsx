import type { Metadata } from 'next'
import Link from 'next/link'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/allergens',
      title: 'Allergen Information',
      description:
        'Full allergen information for every item on the Chicken Time Reigate menu. Ask staff before ordering if you have a severe allergy.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

const ALLERGENS = [
  { name: 'Celery',      description: 'Including celery stalks, leaves, seeds and celeriac.' },
  { name: 'Cereals containing gluten', description: 'Wheat, rye, barley, oats and their hybrids.' },
  { name: 'Crustaceans', description: 'Prawns, crabs, lobster and crayfish.' },
  { name: 'Eggs',        description: 'Including foods made with eggs such as mayonnaise.' },
  { name: 'Fish',        description: 'Including foods made with fish such as Worcestershire sauce.' },
  { name: 'Lupin',       description: 'Including lupin seeds and flour.' },
  { name: 'Milk',        description: 'Including dairy products such as cheese, butter and cream.' },
  { name: 'Molluscs',    description: 'Including mussels, oysters, squid and snails.' },
  { name: 'Mustard',     description: 'Including mustard leaves, seeds, powder and prepared mustard.' },
  { name: 'Nuts',        description: 'Almonds, cashews, hazelnuts, pecan, pistachios and walnuts.' },
  { name: 'Peanuts',     description: 'Including foods made with peanut oil.' },
  { name: 'Sesame',      description: 'Including sesame seeds and sesame oil (tahini).' },
  { name: 'Soya',        description: 'Including foods made with soya such as tofu and soy sauce.' },
  { name: 'Sulphites & Sulphur dioxide', description: 'Preservatives found in some wines, dried fruit and meat.' },
]

export default function AllergensPage() {
  return (
    <div className="min-h-screen bg-[#171515] px-4 py-16">
      <div className="max-w-2xl mx-auto">
        <div className="mb-10">
          <h1 className="font-heading font-black text-white mb-3">Allergen Information</h1>
          <p className="text-base leading-relaxed">
            Our dishes may contain or come into contact with any of the 14 major allergens listed
            below. If you have a food allergy or intolerance, please inform us before ordering.
            We cannot guarantee any dish is completely allergen-free.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {ALLERGENS.map(({ name, description }) => (
            <div key={name} className="border rounded-xl border-white/8 p-4">
              <p className="font-semibold text-sm mb-0.5">{name}</p>
              <p className="text-zinc-400 leading-relaxed">{description}</p>
            </div>
          ))}
        </div>

        <p className="mt-8 text-zinc-400 leading-relaxed">
          For detailed allergen information on a specific dish, please call us before ordering.
          Information is correct at time of publication but ingredients may change.
        </p>

        <div className="mt-8">
          <Link href="/" className="font-bold text-sm hover:underline">
            ← Back to home
          </Link>
        </div>
      </div>
    </div>
  )
}
