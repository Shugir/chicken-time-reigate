'use client'

import Script from 'next/script'
import {
  sanitizeGa4Id,
  sanitizeGtmId,
  sanitizePixelId,
  sanitizeTikTokId,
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
 * the visitor accepts. Until then this stays unmounted. GA4, the Meta pixel and the TikTok
 * pixel do not load before consent; the GTM container is also held back, which is the
 * stricter reading of UK PECR.
 */
export function Analytics({ config, enabled }: { config: TrackingConfig; enabled: boolean }) {
  if (!enabled) return null

  const ga4   = sanitizeGa4Id(config.ga4_measurement_id)
  const gtm   = sanitizeGtmId(config.gtm_container_id)
  const pixel = sanitizePixelId(config.meta_pixel_id)
  const tiktok = sanitizeTikTokId(config.tiktok_pixel_id)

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

      {/* disablePushState: Meta would otherwise log its own PageView on every client
          navigation, doubling the one PixelEventListeners sends. */}
      {pixel && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq.disablePushState=true;fbq('init','${pixel}');fbq('track','PageView');`}
        </Script>
      )}

      {tiktok && (
        <Script id="tiktok-pixel" strategy="afterInteractive">
          {`!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=d.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=d.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};
ttq.load('${tiktok}');ttq.page();}(window,document,'ttq');`}
        </Script>
      )}
    </>
  )
}
