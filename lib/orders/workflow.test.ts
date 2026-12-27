import { describe, expect, it } from 'vitest'
import { ORDER_VIEWS, isWorkflowAction, orderStatusLabel, workflowActions } from './workflow'

describe('workflowActions', () => {
  it.each([
    ['pending_approval', 'delivery', ['accept', 'cancel']],
    ['preparing', 'delivery', ['ready', 'cancel']],
    ['ready', 'delivery', ['assign', 'cancel']],
    ['ready', 'pickup', ['complete', 'cancel']],
    ['dispatched', 'delivery', ['complete', 'assign', 'cancel']],
    ['returned', 'delivery', ['assign', 'cancel']],
  ])('%s %s order allows %j', (status, order_type, actions) => {
    expect(workflowActions({ status, order_type })).toEqual(actions)
  })

  it.each(['pending', 'delivered', 'cancelled', 'failed', 'something_new'])('%s allows nothing', (status) => {
    expect(workflowActions({ status, order_type: 'delivery' })).toEqual([])
  })
})

it('knows its own actions only', () => {
  expect(isWorkflowAction('ready')).toBe(true)
  expect(isWorkflowAction('delivered')).toBe(false)
  expect(isWorkflowAction(undefined)).toBe(false)
})

it('labels statuses the way staff read them', () => {
  expect(['pending_approval', 'dispatched', 'preparing'].map(orderStatusLabel)).toEqual(['Incoming', 'Out for delivery', 'Preparing'])
})

it('the Active tab holds every order that still has a step to take, and only those', () => {
  const statuses = ['pending', 'pending_approval', 'preparing', 'ready', 'dispatched', 'delivered', 'returned', 'cancelled', 'failed']
  expect([...ORDER_VIEWS[0].statuses].sort())
    .toEqual(statuses.filter((status) => workflowActions({ status, order_type: 'delivery' }).length > 0).sort())
})
