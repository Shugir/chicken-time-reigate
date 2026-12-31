// Rules for the homepage hero picture. Pure: shared by the upload route, the admin page and tests.
//
// The hero (components/home/HomeHero.tsx) is the full screen width and the screen height less
// the site header, and the picture is cropped to fill it (object-cover, centred).

/** h-16 in SiteHeader; the hero's height is calc(100dvh - 4rem). */
export const SITE_HEADER_HEIGHT = 64

export const HERO_VIEWS = [
  { key: 'mobile', label: 'Mobile', width: 375, height: 812, largest: { width: 375, height: 812 } },
  { key: 'tablet', label: 'Tablet', width: 768, height: 1024, largest: { width: 768, height: 1024 } },
  // Previewed at a laptop size, checked at a full-size monitor.
  { key: 'desktop', label: 'Desktop', width: 1440, height: 900, largest: { width: 1920, height: 1080 } },
] as const

export interface Size { width: number; height: number }

/** The space the picture has to fill on a screen. */
export const heroBox = (screen: Size): Size => ({ width: screen.width, height: screen.height - SITE_HEADER_HEIGHT })

const BOXES = HERO_VIEWS.map((v) => ({ ...v, box: heroBox(v.largest) }))

/** Smallest picture that fills every view without being stretched. */
export const HERO_MIN: Size = {
  width: Math.max(...BOXES.map((v) => v.box.width)),
  height: Math.max(...BOXES.map((v) => v.box.height)),
}

/** Every view must show at least this much of the picture, as a phone does with the default one. */
export const HERO_MIN_VISIBLE = 0.25

export const HERO_MAX_BYTES = 4 * 1024 * 1024 // Vercel refuses request bodies over 4.5 MB
export const HERO_FORMATS: readonly string[] = ['jpeg', 'png', 'webp']

/** Share of the picture left after cropping it to fill the box. */
export function visibleShare(image: Size, box: Size): number {
  const a = image.width / image.height
  const b = box.width / box.height
  return Math.min(a / b, b / a)
}

export interface HeroViewCheck { key: string; label: string; ok: boolean; needs: Size; visible: number; problem: string | null }
export interface HeroCheck { ok: boolean; views: HeroViewCheck[]; error: string | null }

const px = (s: Size) => `${s.width} x ${s.height} pixels`
const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Whether the picture works on every view, and if not, why, in words for staff. */
export function checkHeroSize(image: Size): HeroCheck {
  const views = BOXES.map(({ key, label, box }): HeroViewCheck => {
    const visible = visibleShare(image, box)
    const small = image.width < box.width || image.height < box.height
    const problem = small ? `Too small: needs at least ${px(box)}`
      : visible < HERO_MIN_VISIBLE ? `Wrong shape: only ${Math.floor(visible * 100)}% of the picture would show`
      : null
    return { key, label, ok: !problem, needs: box, visible, problem }
  })

  const reasons: string[] = []
  const small = views.filter((v) => v.problem?.startsWith('Too small'))
  if (small.length) {
    reasons.push(`The picture must be at least ${px(HERO_MIN)}; yours is ${px(image)}. It would look blurry on ${list(small.map((v) => v.label.toLowerCase()))}.`)
  }
  if (views.some((v) => v.visible < HERO_MIN_VISIBLE)) {
    reasons.push(image.width > image.height
      ? `The picture is too wide for a phone screen: most of it would be cut off. It can be at most twice as wide as it is tall, for example 2400 x 1500 pixels; yours is ${px(image)}.`
      : `The picture is too tall for a computer screen: most of it would be cut off. Use a wide picture, for example 2400 x 1500 pixels; yours is ${px(image)}.`)
  }
  return { ok: reasons.length === 0, views, error: reasons.join(' ') || null }
}

const HERO_PATH = /^home-hero\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-(\d{3,5})x(\d{3,5})\.webp$/

/** The size is in the name, so the page knows the picture's shape without another lookup. */
export const heroPath = (id: string, size: Size) => `home-hero/${id}-${size.width}x${size.height}.webp`

/** The size of an uploaded hero picture, or null when this is not one of our paths. */
export function parseHeroPath(path: unknown): Size | null {
  const m = typeof path === 'string' ? HERO_PATH.exec(path) : null
  return m && { width: Number(m[1]), height: Number(m[2]) }
}

export interface HeroImage { src: string; alt: string; sizes: string }

/** Filling the height makes the picture wider than a narrow screen, so the browser must fetch for that width. */
const sizesFor = ({ width, height }: Size) => `max(100vw, ${Math.ceil((width / height) * 100)}vh)`

export const DEFAULT_HERO: HeroImage = {
  src: '/hero-menu.webp',
  alt: 'New Chicken Time burgers, grilled chicken, wings, buckets, rice boxes, fries and drinks',
  sizes: sizesFor({ width: 1774, height: 887 }),
}

/** The picture to show for a saved path; anything unset or unrecognised is the default. */
export function heroImage(path: string | null | undefined, publicUrl: (path: string) => string): HeroImage {
  const size = parseHeroPath(path)
  return size ? { src: publicUrl(path!), alt: 'Food from New Chicken Time', sizes: sizesFor(size) } : DEFAULT_HERO
}
