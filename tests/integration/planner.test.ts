import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '~~/server/database/schema'
import type { PlanGroup } from '#shared/planner/plan'
import {
  copyPreviousPlan,
  createEntry,
  deleteEntry,
  getMonthPlan,
  listEntries,
  listPlanItems,
  saveMonthPlan,
  updateEntry
} from '~~/server/services/planner'
import { contributeToGoal, getGoalDetail, insertGoal, removeGoal } from '~~/server/services/goals'
import type { Database } from '~~/server/types/database'

/**
 * The monthly plan, against a real Postgres.
 *
 * Needs `pnpm db:up` and `pnpm db:migrate`. Skipped (not failed) without a
 * DATABASE_URL.
 */
const databaseUrl = process.env.DATABASE_URL
const describeWithDb = databaseUrl ? describe : describe.skip

// The services throw Nitro's `createError`, which does not exist in plain Node.
Object.assign(globalThis, {
  createError: (input: { statusCode: number, statusMessage: string }) =>
    Object.assign(new Error(input.statusMessage), input)
})

const NOV = '2026-11-01'
const DEC = '2026-12-01'
const JAN = '2027-01-01'

describeWithDb('the monthly plan (real Postgres)', () => {
  let pool: Pool
  let db: Database
  let ama: string
  let kofi: string
  const users: string[] = []

  const newUser = async () => {
    const id = `test-plan-${randomUUID()}`
    await db.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, emailVerified: true })
    users.push(id)
    return id
  }
  const row = (group: PlanGroup, name: string, planned: number, id?: string) => ({ group, name, planned, id })
  const spend = (userId: string, group: PlanGroup, name: string, amount: number, occurredOn: string) =>
    createEntry(db, userId, { newItem: { group, name }, amount, occurredOn, note: null, goalId: null })
  const save = (userId: string, goalId: string | null, amount: number, group: PlanGroup = 'savings') =>
    createEntry(db, userId, { newItem: { group, name: 'Laptop' }, amount, occurredOn: '2026-12-10', note: null, goalId })
  const newGoal = async (userId: string) =>
    (await insertGoal(db, userId, 'Africa/Accra', { name: 'Laptop', target: 500_000, targetDate: null, alreadySaved: 20_000 })).id
  const savedIn = async (userId: string, goalId: string) =>
    (await getGoalDetail(db, userId, 'Africa/Accra', goalId)).goal.actualPesewas
  const lineOf = (plan: Awaited<ReturnType<typeof getMonthPlan>>, group: PlanGroup, name: string) =>
    plan.groups.find(g => g.group === group)!.items.find(line => line.name === name)

  beforeAll(() => {
    pool = new Pool({ connectionString: databaseUrl })
    db = drizzle(pool, { schema, casing: 'snake_case' })
  })
  beforeEach(async () => {
    ama = await newUser()
    kofi = await newUser()
  })
  afterAll(async () => {
    // Also proves an account with plans and transactions can be deleted.
    for (const id of users) await db.delete(schema.user).where(eq(schema.user.id, id))
    await pool.end()
  })

  it('savings towards a goal come out of the month and count in the goal, once each', async () => {
    const goalId = await newGoal(ama)
    await save(ama, goalId, 50_000)
    await save(ama, goalId, 30_000)
    // Two of each kind: a careless join would multiply them.
    await contributeToGoal(db, ama, goalId, { amount: 5_000, occurredOn: '2026-12-11', note: null })
    await save(ama, null, 7_000)

    expect(await savedIn(ama, goalId)).toBe(105_000)
    expect((await getMonthPlan(db, ama, DEC)).leftPesewas).toBe(-87_000)
    const { entries } = await getGoalDetail(db, ama, 'Africa/Accra', goalId)
    expect(entries.filter(entry => entry.source === 'transaction').map(entry => entry.amountPesewas).sort())
      .toEqual([30_000, 50_000])
    expect((await listEntries(db, ama, DEC)).entries.filter(entry => entry.goalName === 'Laptop')).toHaveLength(2)
  })

  it('editing, unlinking or deleting the transaction moves the goal with it', async () => {
    const goalId = await newGoal(ama)
    const entry = await save(ama, goalId, 50_000)
    const edit = (amount: number, goal: string | null) =>
      updateEntry(db, ama, entry.id, { itemId: entry.itemId, amount, occurredOn: '2026-12-10', note: null, goalId: goal })

    await edit(80_000, goalId)
    expect(await savedIn(ama, goalId)).toBe(100_000)
    await edit(80_000, null)
    expect(await savedIn(ama, goalId)).toBe(20_000)
    await edit(80_000, goalId)
    await deleteEntry(db, ama, entry.id)
    expect(await savedIn(ama, goalId)).toBe(20_000)
  })

  it("refuses a goal on anything but savings, and another user's goal", async () => {
    const goalId = await newGoal(ama)
    await expect(save(ama, goalId, 1_000, 'expenses')).rejects.toMatchObject({ statusCode: 400 })
    await expect(save(kofi, goalId, 1_000)).rejects.toMatchObject({ statusCode: 404 })
    const own = await save(kofi, null, 1_000)
    await expect(updateEntry(db, kofi, own.id, {
      itemId: own.itemId, amount: 1_000, occurredOn: '2026-12-10', note: null, goalId
    })).rejects.toMatchObject({ statusCode: 404 })
    expect(await savedIn(ama, goalId)).toBe(20_000)
  })

  it('a goal with only transactions in it cannot be deleted', async () => {
    const goal = await insertGoal(db, ama, 'Africa/Accra', { name: 'Laptop', target: 500_000, targetDate: null, alreadySaved: null })
    const entry = await save(ama, goal.id, 1_000)
    await expect(removeGoal(db, ama, goal.id)).rejects.toMatchObject({ statusCode: 409 })
    await deleteEntry(db, ama, entry.id)
    expect(await removeGoal(db, ama, goal.id)).toEqual({ deleted: true })
  })

  it('an untouched month is empty, not an error', async () => {
    const plan = await getMonthPlan(db, ama, '2026-12-14')
    expect(plan).toMatchObject({ month: DEC, exists: false, leftPesewas: 0, copyFrom: null })
  })

  it('counts only entries dated in the month, first and last day included', async () => {
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [row('expenses', 'Food', 50_000)] })
    await spend(ama, 'expenses', 'Food', 1, '2026-11-30')
    await spend(ama, 'expenses', 'Food', 10, '2026-12-01')
    await spend(ama, 'expenses', 'Food', 100, '2026-12-31')
    await spend(ama, 'expenses', 'Food', 1_000, '2027-01-01')

    const plan = await getMonthPlan(db, ama, DEC)
    expect(plan.moneyOutPesewas).toBe(110)
    // The breakdown follows the month too, which the bought spreadsheet's did not.
    expect(plan.breakdown.map(share => share.amountPesewas)).toEqual([110])
    expect((await listEntries(db, ama, DEC)).moneyOutPesewas).toBe(110)
  })

  it('does not count a transaction twice when two groups share a name', async () => {
    await spend(ama, 'bills', 'Car', 700, '2026-12-03')
    await spend(ama, 'savings', 'Car', 50, '2026-12-03')
    const plan = await getMonthPlan(db, ama, DEC)
    expect(lineOf(plan, 'bills', 'Car')!.actualPesewas).toBe(700)
    expect(lineOf(plan, 'savings', 'Car')!.actualPesewas).toBe(50)
    expect(plan.moneyOutPesewas).toBe(750)
  })

  it('files a name typed in another case under the item that exists', async () => {
    await spend(ama, 'expenses', 'Food', 100, '2026-12-03')
    await spend(ama, 'expenses', 'food', 200, '2026-12-04')
    expect(await listPlanItems(db, ama)).toHaveLength(1)
    expect(lineOf(await getMonthPlan(db, ama, DEC), 'expenses', 'Food')!.actualPesewas).toBe(300)
  })

  it('renaming a planned item keeps its transactions', async () => {
    await spend(ama, 'bills', 'Lite', 900, '2026-12-03')
    const [item] = await listPlanItems(db, ama)
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [row('bills', 'Light', 1_000, item!.id)] })
    expect(lineOf(await getMonthPlan(db, ama, DEC), 'bills', 'Light')).toMatchObject({
      actualPesewas: 900, targetPesewas: 1_000, isPlanned: true
    })
  })

  it('refuses a rename onto another item, and changes nothing', async () => {
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [row('bills', 'Rent', 1), row('bills', 'Water', 2)] })
    const water = (await listPlanItems(db, ama)).find(item => item.name === 'Water')!
    await expect(saveMonthPlan(db, ama, { month: DEC, carryOver: true, items: [row('bills', 'rent', 5, water.id)] }))
      .rejects.toMatchObject({ statusCode: 409 })
    const plan = await getMonthPlan(db, ama, DEC)
    expect(plan.carryOver).toBe(false)
    expect(lineOf(plan, 'bills', 'Water')!.targetPesewas).toBe(2)
  })

  it('taking an item off the plan keeps the money already spent on it', async () => {
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [row('expenses', 'Food', 500), row('expenses', 'Fun', 100)] })
    await spend(ama, 'expenses', 'Food', 80, '2026-12-03')
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [] })
    expect(lineOf(await getMonthPlan(db, ama, DEC), 'expenses', 'Food')).toMatchObject({ isPlanned: false, actualPesewas: 80 })
    // "Fun" is on no plan and has no transactions, so it is gone from the picker.
    expect((await listPlanItems(db, ama)).map(item => item.name)).toEqual(['Food'])
  })

  it('copies the latest earlier month once, and leaves the original alone', async () => {
    await saveMonthPlan(db, ama, { month: NOV, carryOver: false, items: [row('bills', 'Rent', 1_200), row('income', 'Salary', 5_000)] })
    expect((await getMonthPlan(db, ama, JAN)).copyFrom).toEqual({ month: NOV, label: 'November 2026' })

    await copyPreviousPlan(db, ama, { month: JAN, carryOver: false })
    await expect(copyPreviousPlan(db, ama, { month: JAN, carryOver: false })).rejects.toMatchObject({ statusCode: 409 })

    const rent = (await listPlanItems(db, ama)).find(item => item.name === 'Rent')!
    await saveMonthPlan(db, ama, { month: JAN, carryOver: false, items: [row('bills', 'Rent', 1_500, rent.id)] })
    expect(lineOf(await getMonthPlan(db, ama, NOV), 'bills', 'Rent')!.targetPesewas).toBe(1_200)
    expect(lineOf(await getMonthPlan(db, ama, JAN), 'bills', 'Rent')!.targetPesewas).toBe(1_500)
  })

  it('carries over what was left, and follows a later correction to last month', async () => {
    await spend(ama, 'income', 'Salary', 5_000, '2026-11-02')
    const food = await spend(ama, 'expenses', 'Food', 1_000, '2026-11-20')
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [] })
    expect(await getMonthPlan(db, ama, DEC)).toMatchObject({ leftPesewas: 0, availableToCarryPesewas: 4_000 })

    await saveMonthPlan(db, ama, { month: DEC, carryOver: true, items: [] })
    expect(await getMonthPlan(db, ama, DEC)).toMatchObject({ carriedPesewas: 4_000, leftPesewas: 4_000 })

    await updateEntry(db, ama, food.id, { itemId: food.itemId, amount: 1_500, occurredOn: '2026-11-20', note: null, goalId: null })
    expect((await getMonthPlan(db, ama, DEC)).leftPesewas).toBe(3_500)
  })

  it('moving a transaction to another month moves it out of this one', async () => {
    const entry = await spend(ama, 'expenses', 'Food', 100, '2026-12-03')
    await updateEntry(db, ama, entry.id, { itemId: entry.itemId, amount: 100, occurredOn: '2026-11-30', note: null, goalId: null })
    expect((await getMonthPlan(db, ama, DEC)).moneyOutPesewas).toBe(0)
    expect((await getMonthPlan(db, ama, NOV)).moneyOutPesewas).toBe(100)
  })

  it("never shows or touches another user's plan, items or transactions", async () => {
    await saveMonthPlan(db, ama, { month: DEC, carryOver: false, items: [row('bills', 'Rent', 1_200)] })
    const entry = await spend(ama, 'bills', 'Rent', 1_200, '2026-12-03')
    const input = { itemId: entry.itemId, amount: 5, occurredOn: '2026-12-03', note: null, goalId: null }

    await expect(createEntry(db, kofi, input)).rejects.toMatchObject({ statusCode: 404 })
    await expect(deleteEntry(db, kofi, entry.id)).rejects.toMatchObject({ statusCode: 404 })
    await expect(saveMonthPlan(db, kofi, { month: DEC, carryOver: false, items: [row('bills', 'Stolen', 1, entry.itemId)] }))
      .rejects.toMatchObject({ statusCode: 404 })
    await expect(copyPreviousPlan(db, kofi, { month: JAN, carryOver: false })).rejects.toMatchObject({ statusCode: 404 })

    const own = await spend(kofi, 'bills', 'Rent', 7, '2026-12-03')
    await expect(updateEntry(db, kofi, entry.id, { ...input, itemId: own.itemId })).rejects.toMatchObject({ statusCode: 404 })

    expect((await getMonthPlan(db, kofi, DEC)).moneyOutPesewas).toBe(7)
    expect((await getMonthPlan(db, ama, DEC)).moneyOutPesewas).toBe(1_200)
    expect((await listEntries(db, kofi, DEC)).entries).toHaveLength(1)
  })
})
