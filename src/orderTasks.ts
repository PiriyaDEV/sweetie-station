import { currentStep, flowOf, orderMoney, stepRank } from './orderFlow.ts'
import type { SheetOrder } from './sheet'

/** The kinds of work shown on the home screen, most urgent first. */
export const TASK_KEYS = ['sendToday', 'collect', 'buy', 'arrive', 'pack', 'ship', 'close'] as const
export type TaskKey = typeof TASK_KEYS[number]

export function isTaskKey(value: string | undefined): value is TaskKey {
  return TASK_KEYS.includes(value as TaskKey)
}

/** Work waiting on an order. `today` is YYYY-MM-DD in local time. */
export function tasksOf(order: SheetOrder, today: string): TaskKey[] {
  const flow = flowOf(order)
  if (flow.cancelled || order.shippingStatus === 'ยกเลิก') return []
  // Imported orders carry no flow. Ones without a status, or already sent, are history rather than work.
  if (order.flow?.v !== 2 && (!order.shippingStatus || stepRank(flow.step) >= stepRank('shipped'))) return []
  const tasks: TaskKey[] = []
  if (flow.shipOn && flow.shipOn <= today && stepRank(flow.step) < stepRank('shipped')) tasks.push('sendToday')
  const step = currentStep(order, flow)
  if (step === 'paid' || step === 'balance') tasks.push('collect')
  else if (step === 'purchased') tasks.push('buy')
  else if (step === 'arrived') tasks.push('arrive')
  else if (step === 'shipMethod' || step === 'packed') tasks.push('pack')
  else if (step === 'shipped') tasks.push('ship')
  else if (step === 'closed') tasks.push('close')
  return tasks
}

/** What the customer still owes; 0 for cancelled orders. */
export function owedOn(order: SheetOrder) {
  const flow = flowOf(order)
  return flow.cancelled ? 0 : orderMoney(order, flow).outstanding
}

/** Finds an order by customer, item, tracking number, phone, address or note. */
export function orderMatchesQuery(order: SheetOrder, query: string) {
  const key = query.trim().toLocaleLowerCase()
  if (!key) return true
  const flow = flowOf(order)
  const text = [order.lineName, order.customerName, ...order.lines.map((line) => line.itemName), order.trackingNo, flow.address?.name, flow.address?.phone, flow.address?.text, flow.note].filter(Boolean).join('\n').toLocaleLowerCase()
  if (text.includes(key)) return true
  // "081-234-5678" and "0812345678" are the same phone number.
  const digits = key.replace(/[\s-]/g, '')
  return /^\d{4,}$/.test(digits) && (flow.address?.phone ?? '').replace(/\D/g, '').includes(digits)
}
