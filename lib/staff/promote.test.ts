import { describe, it, expect } from 'vitest'
import { effectivePermissions, escalationError, isStaffRole, permissionsForRole, portalForRole } from './promote'

describe('escalationError', () => {
  it('lets an owner grant anything', () => {
    expect(escalationError({ role: 'owner', permissions: [] }, 'owner', ['Refunds'])).toBeNull()
  })
  it('stops a non-owner creating an owner', () => {
    expect(escalationError({ role: 'admin', permissions: ['UserControl'] }, 'owner', [])).toMatch(/owner/)
  })
  it('stops a non-owner granting permissions they lack, naming them', () => {
    expect(escalationError({ role: 'admin', permissions: ['Kitchen'] }, 'staff', ['Kitchen', 'Refunds'])).toMatch(/Refunds/)
  })
  it('allows a non-owner within their own permissions', () => {
    expect(escalationError({ role: 'admin', permissions: ['Kitchen'] }, 'kitchen', ['Kitchen'])).toBeNull()
  })
})

describe('role helpers', () => {
  it('validates roles', () => {
    expect(isStaffRole('driver')).toBe(true)
    expect(isStaffRole('customer')).toBe(false)
    expect(isStaffRole(undefined)).toBe(false)
  })
  it('drivers always carry the Driver permission, without duplicates', () => {
    expect(permissionsForRole('driver', [])).toEqual(['Driver'])
    expect(permissionsForRole('driver', ['Driver', 'Driver'])).toEqual(['Driver'])
    expect(permissionsForRole('kitchen', ['Kitchen'])).toEqual(['Kitchen'])
  })
  it('sends each role to its portal', () => {
    expect(portalForRole('driver').path).toBe('/driver')
    expect(portalForRole('kitchen').path).toBe('/kitchen')
    expect(portalForRole('manager').path).toBe('/admin')
  })
})

describe('effectivePermissions', () => {
  it('always lets an admin see and manage orders', () => {
    expect(effectivePermissions('admin', ['Deals'])).toEqual(['Deals', 'Orders', 'OrdersDispatch', 'Customers', 'DesignPage'])
  })
  it('always lets a manager change the homepage, and nothing else unticked', () => {
    expect(effectivePermissions('manager', ['Orders'])).toEqual(['Orders', 'DesignPage'])
    expect(effectivePermissions('manager', ['DesignPage'])).toEqual(['DesignPage'])
  })
  it('gives everyone else only what is ticked, and managing orders includes seeing them', () => {
    expect(effectivePermissions('staff', ['OrdersDispatch'])).toEqual(['OrdersDispatch', 'Orders'])
    expect(effectivePermissions('kitchen', ['Kitchen'])).toEqual(['Kitchen'])
  })
})
