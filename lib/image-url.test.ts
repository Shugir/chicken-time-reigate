import { describe, it, expect } from 'vitest'
import { isPrivateImageUrl } from './image-url'

describe('isPrivateImageUrl', () => {
  it('flags local Supabase storage, which next/image refuses to optimise', () => {
    expect(isPrivateImageUrl('http://127.0.0.1:54321/storage/v1/object/public/menu-images/deals/a.jpeg')).toBe(true)
  })

  it('flags localhost and private LAN hosts', () => {
    expect(isPrivateImageUrl('http://localhost:54321/x.jpg')).toBe(true)
    expect(isPrivateImageUrl('http://192.168.1.20/x.jpg')).toBe(true)
    expect(isPrivateImageUrl('http://172.16.0.5/x.jpg')).toBe(true)
  })

  it('leaves public hosts alone so they keep the optimiser', () => {
    expect(isPrivateImageUrl('https://images.unsplash.com/photo-1.jpg')).toBe(false)
    expect(isPrivateImageUrl('https://nxvtfcfwvqfihqxmtgpc.supabase.co/storage/v1/x.jpg')).toBe(false)
  })

  it('treats a relative path as optimisable', () => {
    expect(isPrivateImageUrl('/chicken-time-logo_v1.png')).toBe(false)
  })

  it('returns false for a missing url', () => {
    expect(isPrivateImageUrl(null)).toBe(false)
    expect(isPrivateImageUrl(undefined)).toBe(false)
  })

  it('does not treat a public host that merely starts with 172 as private', () => {
    expect(isPrivateImageUrl('http://172.32.0.1/x.jpg')).toBe(false)
  })
})
