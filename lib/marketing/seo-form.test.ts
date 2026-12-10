import { describe, expect, it } from 'vitest'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'
import { DESCRIPTION_RANGE, TITLE_RANGE, buildSeoPatch, lengthTone, seoDraftFromSettings } from './seo-form'

const saved = { ...DEFAULT_MARKETING_SETTINGS, seo_home_title: 'Home', service_areas: 'Reigate' }

describe('buildSeoPatch', () => {
  it('is empty when nothing changed', () => {
    expect(buildSeoPatch(saved, seoDraftFromSettings(saved))).toEqual({})
  })

  it('sends only changed fields, trimming and clearing blanks to null', () => {
    const draft = { ...seoDraftFromSettings(saved), seo_home_title: '  ', seo_deals_title: ' Deals ', allow_ai_training_bots: true }
    expect(buildSeoPatch(saved, draft)).toEqual({ seo_home_title: null, seo_deals_title: 'Deals', allow_ai_training_bots: true })
  })

  it('splits cuisine tags and ignores whitespace-only differences', () => {
    const draft = seoDraftFromSettings(saved)
    expect(buildSeoPatch(saved, { ...draft, serves_cuisine: 'Fried Chicken ,Burgers, Fast Food' })).toEqual({})
    expect(buildSeoPatch(saved, { ...draft, serves_cuisine: 'Wings, Takeaway, Wings' })).toEqual({ serves_cuisine: ['Wings', 'Takeaway'] })
  })
})

describe('lengthTone', () => {
  it('grades against the title and description ranges', () => {
    expect(lengthTone(0, TITLE_RANGE)).toBe('empty')
    expect(lengthTone(49, TITLE_RANGE)).toBe('short')
    expect(lengthTone(55, TITLE_RANGE)).toBe('good')
    expect(lengthTone(61, TITLE_RANGE)).toBe('long')
    expect(lengthTone(150, DESCRIPTION_RANGE)).toBe('good')
  })
})
