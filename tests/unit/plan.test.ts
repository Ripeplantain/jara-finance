import { describe, expect, it } from 'vitest'
import { carriedInto, summarisePlan, type PlanItemInput } from '#shared/planner/plan'
import { savePlanSchema, entrySchema } from '#shared/schemas/planner'

const ID = '11111111-1111-4111-8111-111111111111'

const item = (
  id: string,
  group: PlanItemInput['group'],
  plannedPesewas: number | null,
  actualPesewas: number,
  name = id
): PlanItemInput => ({ id, group, name, plannedPesewas, actualPesewas })

describe('summarisePlan', () => {
  // The same figures the bought spreadsheet was checked against.
  const month = [
    item('salary', 'income', 500_000, 500_000),
    item('rent', 'bills', 120_000, 120_000),
    item('light', 'bills', 25_000, 20_000),
    item('food', 'expenses', 50_000, 59_000),
    item('emergency', 'savings', 50_000, 50_000),
    item('loan', 'debt', 30_000, 25_000)
  ]

  it('works out what is left from actual money in and out', () => {
    const plan = summarisePlan(month, 0)
    expect(plan.moneyInPesewas).toBe(500_000)
    expect(plan.moneyOutPesewas).toBe(274_000)
    expect(plan.leftPesewas).toBe(226_000)
  })

  it('works out what would be left if the plan held', () => {
    expect(summarisePlan(month, 0).plannedLeftPesewas).toBe(225_000)
  })

  it('adds carried money to both, and can go below zero', () => {
    expect(summarisePlan(month, 10_000).leftPesewas).toBe(236_000)
    expect(summarisePlan(month, 10_000).plannedLeftPesewas).toBe(235_000)
    expect(summarisePlan([item('food', 'expenses', null, 5_000)], -1_000).leftPesewas).toBe(-6_000)
  })

  it('keeps same-named items in different groups apart', () => {
    const plan = summarisePlan([
      item('a', 'bills', 10_000, 10_000, 'Car'),
      item('b', 'savings', 5_000, 5_000, 'Car')
    ], 0)
    expect(plan.groups.find(g => g.group === 'bills')!.actualPesewas).toBe(10_000)
    expect(plan.groups.find(g => g.group === 'savings')!.actualPesewas).toBe(5_000)
    expect(plan.moneyOutPesewas).toBe(15_000)
  })

  it('counts unplanned spending and marks it as unplanned', () => {
    const plan = summarisePlan([item('taxi', 'expenses', null, 4_000)], 0)
    const line = plan.groups.find(g => g.group === 'expenses')!.items[0]!
    expect(line.isPlanned).toBe(false)
    expect(plan.moneyOutPesewas).toBe(4_000)
  })

  it('breaks down money out only, largest first, adding up to the total', () => {
    const plan = summarisePlan(month, 0)
    expect(plan.breakdown.map(row => row.id)).toEqual(['rent', 'food', 'emergency', 'loan', 'light'])
    expect(plan.breakdown.reduce((sum, row) => sum + row.amountPesewas, 0)).toBe(plan.moneyOutPesewas)
  })

  it('handles an empty month', () => {
    const plan = summarisePlan([], 0)
    expect(plan.leftPesewas).toBe(0)
    expect(plan.breakdown).toEqual([])
  })
})

describe('carriedInto', () => {
  const nets = new Map([['2026-10-01', 5_000], ['2026-11-01', 3_000], ['2026-12-01', -1_000]])

  it('brings nothing in unless the month asks for it', () => {
    expect(carriedInto('2026-12-01', new Set(), nets)).toBe(0)
  })

  it('takes only the month before when that month did not carry over', () => {
    expect(carriedInto('2026-12-01', new Set(['2026-12-01']), nets)).toBe(3_000)
  })

  it('follows an unbroken chain, across a year end and with a loss', () => {
    const all = new Set(['2027-01-01', '2026-12-01', '2026-11-01'])
    expect(carriedInto('2027-01-01', all, nets)).toBe(7_000)
  })
})

describe('savePlanSchema', () => {
  const row = (group: string, name: string, planned: string) => ({ group, name, planned })

  it('reads amounts as pesewas and allows zero', () => {
    const plan = savePlanSchema.parse({ month: '2026-12-01', items: [row('bills', 'Rent', '1,200'), row('debt', 'Loan', '0')] })
    expect(plan.items.map(i => i.planned)).toEqual([120_000, 0])
    expect(plan.carryOver).toBe(false)
  })

  it('refuses a negative amount and a name repeated within a group', () => {
    expect(savePlanSchema.safeParse({ month: '2026-12-01', items: [row('bills', 'Rent', '-5')] }).success).toBe(false)
    const twice = savePlanSchema.safeParse({ month: '2026-12-01', items: [row('bills', 'Rent', '5'), row('bills', 'rent', '6')] })
    expect(twice.error!.issues[0]!.path).toEqual(['items', 1, 'name'])
  })

  it('allows the same name in two groups', () => {
    expect(savePlanSchema.safeParse({ month: '2026-12-01', items: [row('bills', 'Car', '5'), row('savings', 'Car', '6')] }).success).toBe(true)
  })
})

describe('entrySchema', () => {
  const base = { amount: '87.40', occurredOn: '2026-12-05' }

  it('takes an existing item or a new one, but needs exactly one', () => {
    expect(entrySchema.parse({ ...base, itemId: ID }).amount).toBe(8_740)
    const newItem = { group: 'expenses', name: 'Taxi' }
    expect(entrySchema.safeParse({ ...base, newItem }).success).toBe(true)
    expect(entrySchema.safeParse(base).success).toBe(false)
    expect(entrySchema.safeParse({ ...base, itemId: ID, newItem }).success).toBe(false)
  })

  it('refuses zero and impossible dates', () => {
    expect(entrySchema.safeParse({ ...base, itemId: ID, amount: '0' }).success).toBe(false)
    expect(entrySchema.safeParse({ ...base, itemId: ID, occurredOn: '2026-02-30' }).success).toBe(false)
  })
})
