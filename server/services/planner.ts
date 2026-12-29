import { and, asc, desc, eq, gte, lt, lte, sql } from 'drizzle-orm'
import type { CopyPlanInput, EntryInput, SavePlanInput } from '#shared/schemas/planner'
import { assertSafePesewas, sumPesewas } from '#shared/money/pesewas'
import { endOfMonth, monthLabel, startOfMonth, type IsoDate } from '#shared/period/month'
import { carriedInto, summarisePlan, type PlanGroup } from '#shared/planner/plan'
import { goals, planAmounts, planEntries, planItems, planMonths } from '../database/schema'
import type { Database, DatabaseTransaction } from '../types/database'

/**
 * The monthly plan and the transactions measured against it.
 *
 * Nothing derived is stored: actuals, what is left and what carries over are
 * re-read from the entries every time. Every query filters `userId` itself.
 */

type Db = Database | DatabaseTransaction

const toPesewas = (value: string | null) => assertSafePesewas(Number(value ?? 0))

export async function getMonthPlan(db: Database, userId: string, date: IsoDate) {
  const month = startOfMonth(date)

  const [amounts, actuals, planned, nets] = await Promise.all([
    db
      .select({
        id: planItems.id,
        group: planItems.group,
        name: planItems.name,
        planned: planAmounts.plannedPesewas
      })
      .from(planAmounts)
      .innerJoin(planMonths, eq(planMonths.id, planAmounts.planMonthId))
      .innerJoin(planItems, and(eq(planItems.id, planAmounts.itemId), eq(planItems.userId, userId)))
      .where(and(eq(planMonths.userId, userId), eq(planMonths.month, month)))
      .orderBy(asc(planAmounts.sortOrder), asc(planItems.name)),
    db
      .select({
        id: planItems.id,
        group: planItems.group,
        name: planItems.name,
        actual: sql<string>`sum(${planEntries.amountPesewas})::text`
      })
      .from(planEntries)
      .innerJoin(planItems, and(eq(planItems.id, planEntries.itemId), eq(planItems.userId, userId)))
      .where(
        and(
          eq(planEntries.userId, userId),
          gte(planEntries.occurredOn, month),
          lte(planEntries.occurredOn, endOfMonth(month))
        )
      )
      .groupBy(planItems.id, planItems.group, planItems.name)
      .orderBy(asc(planItems.name)),
    db
      .select({ month: planMonths.month, carryOver: planMonths.carryOver })
      .from(planMonths)
      .where(and(eq(planMonths.userId, userId), lte(planMonths.month, month)))
      .orderBy(desc(planMonths.month)),
    // Money in minus money out for each earlier month, for the carry-over chain.
    db
      .select({
        month: sql<string>`to_char(${planEntries.occurredOn}, 'YYYY-MM') || '-01'`,
        net: sql<string>`sum(case when ${planItems.group} = 'income' then ${planEntries.amountPesewas} else -${planEntries.amountPesewas} end)::text`
      })
      .from(planEntries)
      .innerJoin(planItems, and(eq(planItems.id, planEntries.itemId), eq(planItems.userId, userId)))
      .where(and(eq(planEntries.userId, userId), lt(planEntries.occurredOn, month)))
      .groupBy(sql`1`)
  ])

  const actualById = new Map(actuals.map(row => [row.id, toPesewas(row.actual)]))
  const plannedIds = new Set(amounts.map(row => row.id))
  const items = [
    ...amounts.map(row => ({
      id: row.id,
      group: row.group,
      name: row.name,
      plannedPesewas: row.planned,
      actualPesewas: actualById.get(row.id) ?? 0
    })),
    ...actuals
      .filter(row => !plannedIds.has(row.id))
      .map(row => ({
        id: row.id,
        group: row.group,
        name: row.name,
        plannedPesewas: null,
        actualPesewas: actualById.get(row.id)!
      }))
  ]

  const carrying = new Set(planned.filter(row => row.carryOver).map(row => row.month))
  const netByMonth = new Map(nets.map(row => [row.month, toPesewas(row.net)]))
  const current = planned.find(row => row.month === month)
  const previous = planned.find(row => row.month < month)

  return {
    month,
    monthLabel: monthLabel(month),
    exists: current !== undefined,
    carryOver: current?.carryOver ?? false,
    /** What turning carry-over on would bring in, whether or not it is on. */
    availableToCarryPesewas: carriedInto(month, new Set([...carrying, month]), netByMonth),
    /** The latest earlier month with a plan, offered as a starting point. */
    copyFrom: previous ? { month: previous.month, label: monthLabel(previous.month) } : null,
    ...summarisePlan(items, carriedInto(month, carrying, netByMonth))
  }
}

export async function saveMonthPlan(db: Database, userId: string, input: SavePlanInput) {
  const month = startOfMonth(input.month)

  await db.transaction(async (tx) => {
    // Upserting first locks the month's row, so two saves cannot interleave.
    const [row] = await tx
      .insert(planMonths)
      .values({ userId, month, carryOver: input.carryOver })
      .onConflictDoUpdate({
        target: [planMonths.userId, planMonths.month],
        set: { carryOver: input.carryOver, updatedAt: new Date() }
      })
      .returning({ id: planMonths.id })

    const ids: string[] = []
    for (const item of input.items) {
      ids.push(item.id
        ? await renameItem(tx, userId, item.id, item.name)
        : await findOrCreateItem(tx, userId, item.group, item.name))
    }
    if (new Set(ids).size !== ids.length) {
      throw createError({ statusCode: 400, statusMessage: 'The same item is listed twice' })
    }

    await tx.delete(planAmounts).where(eq(planAmounts.planMonthId, row!.id))
    if (ids.length > 0) {
      await tx.insert(planAmounts).values(ids.map((itemId, index) => ({
        planMonthId: row!.id,
        itemId,
        plannedPesewas: input.items[index]!.planned,
        sortOrder: index
      })))
    }
    await pruneUnusedItems(tx, userId)
  })
}

/** Starts a month from the latest earlier plan. Refuses to replace one that exists. */
export async function copyPreviousPlan(db: Database, userId: string, input: CopyPlanInput) {
  const month = startOfMonth(input.month)

  await db.transaction(async (tx) => {
    const [source] = await tx
      .select({ id: planMonths.id })
      .from(planMonths)
      .where(and(eq(planMonths.userId, userId), lt(planMonths.month, month)))
      .orderBy(desc(planMonths.month))
      .limit(1)
    if (!source) {
      throw createError({ statusCode: 404, statusMessage: 'There is no earlier month to copy' })
    }

    const [created] = await tx
      .insert(planMonths)
      .values({ userId, month, carryOver: input.carryOver })
      .onConflictDoNothing()
      .returning({ id: planMonths.id })
    if (!created) {
      throw createError({ statusCode: 409, statusMessage: 'This month already has a plan' })
    }

    const amounts = await tx
      .select({
        itemId: planAmounts.itemId,
        plannedPesewas: planAmounts.plannedPesewas,
        sortOrder: planAmounts.sortOrder
      })
      .from(planAmounts)
      .where(eq(planAmounts.planMonthId, source.id))
    if (amounts.length > 0) {
      await tx.insert(planAmounts).values(amounts.map(row => ({ ...row, planMonthId: created.id })))
    }
  })
}

/** Every item the user has, for the picker on the transaction form. */
export async function listPlanItems(db: Database, userId: string) {
  return db
    .select({ id: planItems.id, group: planItems.group, name: planItems.name })
    .from(planItems)
    .where(eq(planItems.userId, userId))
    .orderBy(asc(planItems.group), asc(planItems.name))
}

export async function listEntries(db: Database, userId: string, date: IsoDate, group?: PlanGroup) {
  const month = startOfMonth(date)
  const entries = await db
    .select({
      id: planEntries.id,
      itemId: planItems.id,
      itemName: planItems.name,
      group: planItems.group,
      amountPesewas: planEntries.amountPesewas,
      occurredOn: planEntries.occurredOn,
      note: planEntries.note,
      goalId: planEntries.goalId,
      goalName: goals.name
    })
    .from(planEntries)
    .innerJoin(planItems, and(eq(planItems.id, planEntries.itemId), eq(planItems.userId, userId)))
    .leftJoin(goals, and(eq(goals.id, planEntries.goalId), eq(goals.userId, userId)))
    .where(
      and(
        eq(planEntries.userId, userId),
        gte(planEntries.occurredOn, month),
        lte(planEntries.occurredOn, endOfMonth(month)),
        group ? eq(planItems.group, group) : undefined
      )
    )
    .orderBy(desc(planEntries.occurredOn), desc(planEntries.createdAt), desc(planEntries.id))

  const total = (keep: (group: PlanGroup) => boolean) =>
    sumPesewas(entries.filter(entry => keep(entry.group)).map(entry => entry.amountPesewas))

  return {
    month,
    entries,
    moneyInPesewas: total(value => value === 'income'),
    moneyOutPesewas: total(value => value !== 'income')
  }
}

export async function createEntry(db: Database, userId: string, input: EntryInput) {
  return db.transaction(async (tx) => {
    const item = await resolveItem(tx, userId, input)
    await assertGoalAllowed(tx, userId, input.goalId, item.group)
    const [entry] = await tx
      .insert(planEntries)
      .values({
        userId,
        itemId: item.id,
        goalId: input.goalId,
        amountPesewas: input.amount,
        occurredOn: input.occurredOn,
        note: input.note
      })
      .returning()
    return entry!
  })
}

export async function updateEntry(db: Database, userId: string, entryId: string, input: EntryInput) {
  return db.transaction(async (tx) => {
    const item = await resolveItem(tx, userId, input)
    await assertGoalAllowed(tx, userId, input.goalId, item.group)
    const [entry] = await tx
      .update(planEntries)
      .set({
        itemId: item.id,
        goalId: input.goalId,
        amountPesewas: input.amount,
        occurredOn: input.occurredOn,
        note: input.note,
        updatedAt: new Date()
      })
      .where(and(eq(planEntries.id, entryId), eq(planEntries.userId, userId)))
      .returning()
    if (!entry) throw entryNotFound()
    await pruneUnusedItems(tx, userId)
    return entry
  })
}

export async function deleteEntry(db: Database, userId: string, entryId: string) {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(planEntries)
      .where(and(eq(planEntries.id, entryId), eq(planEntries.userId, userId)))
      .returning({ id: planEntries.id })
    if (deleted.length === 0) throw entryNotFound()
    await pruneUnusedItems(tx, userId)
  })
  return { deleted: true }
}

function entryNotFound() {
  return createError({ statusCode: 404, statusMessage: 'Transaction not found' })
}

async function resolveItem(db: Db, userId: string, input: EntryInput): Promise<{ id: string, group: PlanGroup }> {
  if (input.newItem) {
    const { group, name } = input.newItem
    return { id: await findOrCreateItem(db, userId, group, name), group }
  }
  const [item] = await db
    .select({ id: planItems.id, group: planItems.group })
    .from(planItems)
    .where(and(eq(planItems.id, input.itemId!), eq(planItems.userId, userId)))
    .limit(1)
  if (!item) throw itemNotFound()
  return item
}

/** Only savings can go towards a goal, and only one of the user's own. */
async function assertGoalAllowed(db: Db, userId: string, goalId: string | null, group: PlanGroup) {
  if (goalId === null) return
  if (group !== 'savings') {
    throw createError({ statusCode: 400, statusMessage: 'Only savings can go towards a goal' })
  }
  const [goal] = await db
    .select({ id: goals.id })
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
    .limit(1)
  if (!goal) throw createError({ statusCode: 404, statusMessage: 'Goal not found' })
}

function itemNotFound() {
  return createError({ statusCode: 404, statusMessage: 'That item does not exist' })
}

async function findOrCreateItem(db: Db, userId: string, group: PlanGroup, name: string) {
  // "food" typed twice is one item, and it keeps the name already stored. The
  // insert goes first so that two requests at once cannot both create it.
  const [created] = await db
    .insert(planItems)
    .values({ userId, group, name })
    .onConflictDoNothing()
    .returning({ id: planItems.id })
  if (created) return created.id

  const [existing] = await db
    .select({ id: planItems.id })
    .from(planItems)
    .where(
      and(
        eq(planItems.userId, userId),
        eq(planItems.group, group),
        sql`lower(${planItems.name}) = lower(${name})`
      )
    )
    .limit(1)
  if (!existing) throw itemNotFound()
  return existing.id
}

async function renameItem(db: Db, userId: string, itemId: string, name: string) {
  try {
    const [item] = await db
      .update(planItems)
      .set({ name, updatedAt: new Date() })
      .where(and(eq(planItems.id, itemId), eq(planItems.userId, userId)))
      .returning({ id: planItems.id })
    if (!item) throw itemNotFound()
    return item.id
  } catch (error) {
    // Drizzle wraps the driver's error, so the Postgres code sits on `cause`.
    const code = (error as { cause?: { code?: string } }).cause?.code
    if (code === '23505') {
      throw createError({ statusCode: 409, statusMessage: `You already have an item called "${name}" in that group` })
    }
    throw error
  }
}

/** Drops items no plan and no transaction uses, so the picker stays short. */
async function pruneUnusedItems(db: Db, userId: string) {
  await db.delete(planItems).where(
    and(
      eq(planItems.userId, userId),
      sql`not exists (select 1 from ${planAmounts} where ${planAmounts.itemId} = ${planItems.id})`,
      sql`not exists (select 1 from ${planEntries} where ${planEntries.itemId} = ${planItems.id})`
    )
  )
}
