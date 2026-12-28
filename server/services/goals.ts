import { and, asc, desc, eq, sql } from 'drizzle-orm'
import type {
  ContributeToGoalInput,
  CreateGoalInput,
  UpdateGoalEntryInput,
  UpdateGoalInput
} from '#shared/schemas/goals'
import { assertSafePesewas, dividePesewas } from '#shared/money/pesewas'
import { deriveProgress, type Progress } from '#shared/money/progress'
import {
  compareIsoDates,
  monthsBetween,
  startOfMonth,
  todayInTimezone,
  type IsoDate
} from '#shared/period/month'
import { goalEntries, goals } from '../database/schema'
import type { Database } from '../types/database'

/**
 * Savings goals and what has been put towards them.
 *
 * Progress is always summed from the contributions, never stored.
 */

export interface GoalProgress extends Progress {
  id: string
  name: string
  status: 'active' | 'achieved' | 'archived'
  targetDate: IsoDate | null
  /** Whole months from this month to the target month, floored at 0. */
  monthsRemaining: number | null
  /**
   * What to put aside each remaining month to land on target. Null when there
   * is no date (nothing to divide by) or the goal is already met.
   */
  suggestedMonthlyPesewas: number | null
  /** True when a dated goal can no longer be reached by its date. */
  isBehind: boolean
}

export async function queryGoals(
  db: Database,
  userId: string,
  timezone: string,
  now: Date = new Date()
): Promise<GoalProgress[]> {
  const today = todayInTimezone(timezone, now)

  const rows = await db
    .select({
      id: goals.id,
      name: goals.name,
      targetPesewas: goals.targetPesewas,
      targetDate: goals.targetDate,
      status: goals.status,
      saved: sql<string>`coalesce(sum(${goalEntries.amountPesewas}), 0)::text`
    })
    .from(goals)
    // The entry join is scoped by `userId` as well as `goalId`: ownership is
    // asserted at every hop rather than inferred from a foreign key.
    .leftJoin(goalEntries, and(eq(goalEntries.goalId, goals.id), eq(goalEntries.userId, userId)))
    .where(eq(goals.userId, userId))
    .groupBy(goals.id)
    .orderBy(asc(goals.status), asc(goals.targetDate), asc(goals.name))

  return rows.map((row) => {
    const progress = deriveProgress(assertSafePesewas(Number(row.saved), 'saved'), row.targetPesewas)
    const monthsRemaining = row.targetDate
      ? Math.max(0, monthsBetween(startOfMonth(today), startOfMonth(row.targetDate)))
      : null

    return {
      id: row.id,
      name: row.name,
      status: row.status,
      targetDate: row.targetDate,
      monthsRemaining,
      // `dividePesewas` puts the remainder in the leading shares, so following
      // the first figure every month never leaves the goal a few pesewas short.
      suggestedMonthlyPesewas:
        monthsRemaining !== null && monthsRemaining > 0 && progress.remainingPesewas > 0
          ? dividePesewas(progress.remainingPesewas, monthsRemaining)[0]!
          : null,
      isBehind:
        row.targetDate !== null
        && progress.remainingPesewas > 0
        && compareIsoDates(today, row.targetDate) > 0,
      ...progress
    }
  })
}

export async function insertGoal(
  db: Database,
  userId: string,
  timezone: string,
  input: CreateGoalInput
) {
  return db.transaction(async (tx) => {
    const [goal] = await tx
      .insert(goals)
      .values({
        userId,
        name: input.name,
        targetPesewas: input.target,
        targetDate: input.targetDate
      })
      .returning()

    // Written with the goal, so a goal can never exist without the amount it
    // was created with.
    if (input.alreadySaved !== null) {
      await tx.insert(goalEntries).values({
        userId,
        goalId: goal!.id,
        amountPesewas: input.alreadySaved,
        occurredOn: todayInTimezone(timezone),
        note: 'Already saved'
      })
    }

    return goal!
  })
}

export async function updateGoal(db: Database, userId: string, goalId: string, input: UpdateGoalInput) {
  const [goal] = await db
    .update(goals)
    .set({
      ...(input.name !== undefined && { name: input.name }),
      ...(input.target !== undefined && { targetPesewas: input.target }),
      ...(input.targetDate !== undefined && { targetDate: input.targetDate }),
      ...(input.status !== undefined && { status: input.status }),
      updatedAt: new Date()
    })
    .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
    .returning()

  if (!goal) throw goalNotFound()
  return goal
}

/**
 * Deletes a goal, but only one with nothing in it.
 *
 * The emptiness check is part of the delete statement itself, not a read
 * before it, so a contribution landing between the two cannot be swept away.
 */
export async function removeGoal(db: Database, userId: string, goalId: string) {
  const deleted = await db
    .delete(goals)
    .where(
      and(
        eq(goals.id, goalId),
        eq(goals.userId, userId),
        sql`not exists (select 1 from ${goalEntries} where ${goalEntries.goalId} = ${goals.id})`
      )
    )
    .returning({ id: goals.id })

  if (deleted.length > 0) return { deleted: true }

  // Nothing was deleted: either it is not this user's goal, or it has money.
  await assertOwnedGoal(db, userId, goalId)
  throw createError({
    statusCode: 409,
    statusMessage: 'This goal has money in it. Remove its contributions before deleting it.'
  })
}

export async function contributeToGoal(
  db: Database,
  userId: string,
  goalId: string,
  input: ContributeToGoalInput
) {
  await assertOwnedGoal(db, userId, goalId)
  const [entry] = await db
    .insert(goalEntries)
    .values({
      userId,
      goalId,
      amountPesewas: input.amount,
      occurredOn: input.occurredOn,
      note: input.note
    })
    .returning()
  return entry!
}

export async function updateGoalEntry(
  db: Database,
  userId: string,
  entryId: string,
  input: UpdateGoalEntryInput
) {
  const [entry] = await db
    .update(goalEntries)
    .set({
      ...(input.amount !== undefined && { amountPesewas: input.amount }),
      ...(input.occurredOn !== undefined && { occurredOn: input.occurredOn }),
      ...(input.note !== undefined && { note: input.note }),
      updatedAt: new Date()
    })
    .where(and(eq(goalEntries.id, entryId), eq(goalEntries.userId, userId)))
    .returning()

  if (!entry) throw contributionNotFound()
  return entry
}

export async function deleteGoalEntry(db: Database, userId: string, entryId: string) {
  const deleted = await db
    .delete(goalEntries)
    .where(and(eq(goalEntries.id, entryId), eq(goalEntries.userId, userId)))
    .returning({ id: goalEntries.id })

  if (deleted.length === 0) throw contributionNotFound()
  return { deleted: true }
}

/** One goal with its progress and contributions, newest first. */
export async function getGoalDetail(db: Database, userId: string, timezone: string, goalId: string) {
  const [all, entries] = await Promise.all([
    queryGoals(db, userId, timezone),
    db
      .select({
        id: goalEntries.id,
        amountPesewas: goalEntries.amountPesewas,
        occurredOn: goalEntries.occurredOn,
        note: goalEntries.note
      })
      .from(goalEntries)
      .where(and(eq(goalEntries.goalId, goalId), eq(goalEntries.userId, userId)))
      .orderBy(desc(goalEntries.occurredOn), desc(goalEntries.createdAt))
  ])
  const goal = all.find(candidate => candidate.id === goalId)
  if (!goal) throw goalNotFound()
  return { goal, entries }
}

async function assertOwnedGoal(db: Database, userId: string, goalId: string) {
  const [goal] = await db
    .select({ id: goals.id })
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
    .limit(1)
  if (!goal) throw goalNotFound()
}

function goalNotFound() {
  return createError({ statusCode: 404, statusMessage: 'Goal not found' })
}

function contributionNotFound() {
  return createError({ statusCode: 404, statusMessage: 'Contribution not found' })
}
