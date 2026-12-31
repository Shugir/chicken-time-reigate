import { describe, it, expect } from 'vitest'
import { staffAreas } from './areas'

const labels = (permissions: string[], isOwner = false) => staffAreas({ permissions, isOwner }).map((a) => a.label)

describe('staffAreas', () => {
  it('shows a customer nothing', () => expect(staffAreas(null)).toEqual([]))

  it('shows each person only what they may open', () => {
    expect(labels([], true)).toEqual(['Admin', 'Kitchen & Dispatch'])
    expect(labels(['Dashboard', 'Kitchen', 'Fleet', 'Driver'])).toEqual(['Admin', 'Kitchen & Dispatch', 'Driver'])
    expect(labels(['Kitchen'])).toEqual(['Kitchen'])
    expect(labels(['Orders', 'OrdersDispatch'])).toEqual(['Admin'])
    // Fleet opens both Fleet & Drivers in the admin and the dispatch board.
    expect(labels(['Fleet'])).toEqual(['Admin', 'Dispatch'])
    expect(labels(['Driver', 'Kitchen'])).toEqual(['Kitchen', 'Driver'])
    expect(labels(['Driver'])).toEqual(['Driver'])
    expect(labels([])).toEqual([])
  })
})
