import { schemaScript } from '@/lib/seo/jsonld'

/**
 * Renders one JSON-LD <script> for a schema node.
 *
 * Server component on purpose: structured data must be in the initial HTML for
 * crawlers that do not execute JavaScript. `schemaScript` escapes anything that
 * could close the tag early.
 */
export function JsonLd({ data }: { data: Record<string, unknown> | null }) {
  if (!data) return null
  return (
    <script
      type="application/ld+json"
      // The payload is JSON we built, and schemaScript escapes <, >, & and the
      // unicode line separators, so no markup can escape this element.
      dangerouslySetInnerHTML={{ __html: schemaScript(data) }}
    />
  )
}
