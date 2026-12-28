import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as schema from '~~/server/database/schema'
import {
  contributeToGoal,
  deleteGoalEntry,
  getGoalDetail,
  insertGoal,
  queryGoals,
  updateGoal,
  updateGoalEntry
} from '~~/server/services/goals'
import type { Database } from '~~/server/types/database'

/**
 * Goals and their contributions, against a real Postgres.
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

describeWithDb('goals (real Postgres)', () => {
  let pool: Pool
  let db: Database
  let goalId: string
  let entryId: string

  const ama = `test-goal-ama-${randomUUID()}`
  const kofi = `test-goal-kofi-${randomUUID()}`
  const timezone = 'Africa/Accra'

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl })
    db = drizzle(pool, { schema, casing: 'snake_case' })
    for (const id of [ama, kofi]) {
      await db.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, emailVerified: true })
    }
  })

  afterAll(async () => {
    for (const id of [ama, kofi]) await db.delete(schema.user).where(eq(schema.user.id, id))
    await pool.end()
  })

  it('counts what was already saved, and suggests a monthly amount to finish on time', async () => {
    const goal = await insertGoal(db, ama, timezone, {
      name: 'Laptop', target: 500_000, targetDate: '2027-02-15', alreadySaved: 100_000
    })
    goalId = goal.id

    const [progress] = await queryGoals(db, ama, timezone, new Date('2026-10-10T12:00:00Z'))
    expect(progress!.actualPesewas).toBe(100_000)
    expect(progress!.monthsRemaining).toBe(4)
    expect(progress!.suggestedMonthlyPesewas).toBe(100_000)
    expect(progress!.isBehind).toBe(false)
  })

  it('a dated goal that was missed is behind, and suggests nothing', async () => {
    const [progress] = await queryGoals(db, ama, timezone, new Date('2027-03-01T12:00:00Z'))
    expect(progress!.isBehind).toBe(true)
    expect(progress!.suggestedMonthlyPesewas).toBeNull()
  })

  it('an empty goal is not finished', async () => {
    // The bought spreadsheet calls these "Completed".
    await insertGoal(db, kofi, timezone, { name: 'Car', target: 900_000, targetDate: null, alreadySaved: null })
    const [progress] = await queryGoals(db, kofi, timezone)
    expect(progress!.percentUsed).toBe(0)
    expect(progress!.isExactlyMet).toBe(false)
  })

  it('adds, edits and removes a contribution, and the total follows', async () => {
    const entry = await contributeToGoal(db, ama, goalId, { amount: 20_000, occurredOn: '2026-10-12', note: 'Bonus' })
    entryId = entry.id
    const saved = async () => (await getGoalDetail(db, ama, timezone, goalId)).goal.actualPesewas
    expect(await saved()).toBe(120_000)

    await updateGoalEntry(db, ama, entryId, { amount: 35_000 })
    const detail = await getGoalDetail(db, ama, timezone, goalId)
    expect(detail.goal.actualPesewas).toBe(135_000)
    expect(detail.entries.find(row => row.id === entryId)!.note).toBe('Bonus')

    await deleteGoalEntry(db, ama, entryId)
    expect(await saved()).toBe(100_000)
  })

  it("another user's goal and contributions do not exist", async () => {
    const own = await contributeToGoal(db, ama, goalId, { amount: 1_000, occurredOn: '2026-10-12', note: null })
    const attempts = [
      () => getGoalDetail(db, kofi, timezone, goalId),
      () => updateGoal(db, kofi, goalId, { name: 'Mine' }),
      () => contributeToGoal(db, kofi, goalId, { amount: 1_000, occurredOn: '2026-10-12', note: null }),
      () => updateGoalEntry(db, kofi, own.id, { amount: 5 }),
      () => deleteGoalEntry(db, kofi, own.id)
    ]
    for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ statusCode: 404 })
    expect((await getGoalDetail(db, ama, timezone, goalId)).goal.actualPesewas).toBe(101_000)
  })
})
