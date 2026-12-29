import { and, asc, eq, sql } from 'drizzle-orm'
import type {
  ContributeToGoalInput,
  CreateGoalInput,
  UpdateGoalEntryInput,
  UpdateGoalInput
} from '#shared/schemas/goals'
import { addPesewas, assertSafePesewas, dividePesewas } from '#shared/money/pesewas'
import { deriveProgress, type Progress } from '#shared/money/progress'
import {
  compareIsoDates,
  monthsBetween,
  startOfMonth,
  todayInTimezone,
  type IsoDate
} from '#shared/period/month'
import { goalEntries, goals, planEntries, planItems } from '../database/schema'
import type { Database } from '../types/database'

/**
 * Savings goals and what has been put towards them.
 *
 * Money reaches a goal in two ways: a savings transaction that names it, which
 * also comes out of the month, or a contribution added on the goal itself, which
 * does not. Progress is always summed from both, never stored.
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

  // Summed separately before joining: joining both sets of rows to the goal at
  // once would count each contribution once per transaction.
  const contributed = db
    .select({
      goalId: goalEntries.goalId,
      total: sql<string>`sum(${goalEntries.amountPesewas})::text`.as('contributed_total')
    })
    .from(goalEntries)
    .where(eq(goalEntries.userId, userId))
    .groupBy(goalEntries.goalId)
    .as('contributed')
  const transacted = db
    .select({
      goalId: planEntries.goalId,
      total: sql<string>`sum(${planEntries.amountPesewas})::text`.as('transacted_total')
    })
    .from(planEntries)
    .where(eq(planEntries.userId, userId))
    .groupBy(planEntries.goalId)
    .as('transacted')

  const rows = await db
    .select({
      id: goals.id,
      name: goals.name,
      targetPesewas: goals.targetPesewas,
      targetDate: goals.targetDate,
      status: goals.status,
      contributed: contributed.total,
      transacted: transacted.total
    })
    .from(goals)
    .leftJoin(contributed, eq(contributed.goalId, goals.id))
    .leftJoin(transacted, eq(transacted.goalId, goals.id))
    .where(eq(goals.userId, userId))
    .orderBy(asc(goals.status), asc(goals.targetDate), asc(goals.name))

  return rows.map((row) => {
    const saved = addPesewas(
      assertSafePesewas(Number(row.contributed ?? 0), 'contributed'),
      assertSafePesewas(Number(row.transacted ?? 0), 'transacted')
    )
    const progress = deriveProgress(saved, row.targetPesewas)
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
        sql`not exists (select 1 from ${goalEntries} where ${goalEntries.goalId} = ${goals.id})`,
        sql`not exists (select 1 from ${planEntries} where ${planEntries.goalId} = ${goals.id})`
      )
    )
    .returning({ id: goals.id })

  if (deleted.length > 0) return { deleted: true }

  // Nothing was deleted: either it is not this user's goal, or it has money.
  await assertOwnedGoal(db, userId, goalId)
  throw createError({
    statusCode: 409,
    statusMessage: 'This goal has money in it. Remove what has gone in before deleting it.'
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

/** One goal with its progress and everything that went into it, newest first. */
export async function getGoalDetail(db: Database, userId: string, timezone: string, goalId: string) {
  const [all, contributions, transactions] = await Promise.all([
    queryGoals(db, userId, timezone),
    db
      .select({
        id: goalEntries.id,
        amountPesewas: goalEntries.amountPesewas,
        occurredOn: goalEntries.occurredOn,
        note: goalEntries.note,
        createdAt: goalEntries.createdAt
      })
      .from(goalEntries)
      .where(and(eq(goalEntries.goalId, goalId), eq(goalEntries.userId, userId))),
    db
      .select({
        id: planEntries.id,
        amountPesewas: planEntries.amountPesewas,
        occurredOn: planEntries.occurredOn,
        note: planEntries.note,
        itemName: planItems.name,
        createdAt: planEntries.createdAt
      })
      .from(planEntries)
      .innerJoin(planItems, and(eq(planItems.id, planEntries.itemId), eq(planItems.userId, userId)))
      .where(and(eq(planEntries.goalId, goalId), eq(planEntries.userId, userId)))
  ])
  const goal = all.find(candidate => candidate.id === goalId)
  if (!goal) throw goalNotFound()

  // `source` tells the page where a row is edited: a transaction belongs to its
  // month, so it is changed there and this total follows.
  const entries = [
    ...contributions.map(row => ({ ...row, source: 'contribution' as const, itemName: null })),
    ...transactions.map(row => ({ ...row, source: 'transaction' as const }))
  ].sort((a, b) =>
    compareIsoDates(b.occurredOn, a.occurredOn) || b.createdAt.getTime() - a.createdAt.getTime())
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
