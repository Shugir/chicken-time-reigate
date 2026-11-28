'use client'

import Script from 'next/script'
import {
  sanitizeGa4Id,
  sanitizeGtmId,
  sanitizePixelId,
  type TrackingConfig,
} from '@/lib/seo/analytics'

/**
 * Loads tracking only when an admin has set a valid ID.
 *
 * With every field empty this component renders nothing at all: no script tag,
 * no network request, no inline bootstrap. That is the default state after the
 * migration.
 *
 * Consent: when the cookie banner is shown, the ids are only handed over once
 * the visitor accepts. Until then this stays unmounted. GA4 and the Meta pixel
 * do not load before consent; the GTM container is also held back, which is the
 * stricter reading of UK PECR.
 */
export function Analytics({ config, enabled }: { config: TrackingConfig; enabled: boolean }) {
  if (!enabled) return null

  const ga4   = sanitizeGa4Id(config.ga4_measurement_id)
  const gtm   = sanitizeGtmId(config.gtm_container_id)
  const pixel = sanitizePixelId(config.meta_pixel_id)

  return (
    <>
      {gtm && (
        <>
          <Script id="gtm-loader" strategy="afterInteractive">
            {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});
var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';
j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})
(window,document,'script','dataLayer','${gtm}');`}
          </Script>
        </>
      )}

      {ga4 && !gtm && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${ga4}`}
            strategy="afterInteractive"
          />
          <Script id="ga4-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());gtag('config','${ga4}');`}
          </Script>
        </>
      )}

      {pixel && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${pixel}');fbq('track','PageView');`}
        </Script>
      )}
    </>
  )
}
