import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core'
import { createdAt, pesewas, updatedAt } from './columns'
import { user } from './auth'
import { goals } from './goals'

export const planGroup = pgEnum('plan_group', ['income', 'bills', 'expenses', 'savings', 'debt'])

/**
 * Something a user plans for or spends on: "Rent" under Bills, "Food" under
 * Expenses. An item outlives any one month, so next month's Rent is the same
 * Rent and a transaction never has to be re-filed.
 *
 * Totals are always joined on `id`, never on `name`. Two items may share a name
 * in different groups without either one's transactions counting for both.
 */
export const planItems = pgTable(
  'plan_items',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    group: planGroup().notNull(),
    name: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  table => [
    uniqueIndex('plan_items_user_group_name_idx').on(
      table.userId,
      table.group,
      sql`lower(${table.name})`
    )
  ]
)

/** One planned month per user. `carryOver` brings in what the month before left. */
export const planMonths = pgTable(
  'plan_months',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    month: date({ mode: 'string' }).notNull(),
    // A flag, not an amount: what was left is derived from the entries, so
    // correcting last month's transactions corrects this month too.
    carryOver: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  table => [
    uniqueIndex('plan_months_user_month_idx').on(table.userId, table.month),
    check('plan_months_is_month_start', sql`extract(day from ${table.month}) = 1`)
  ]
)

/** What was planned for one item in one month. Zero is allowed: "none this month". */
export const planAmounts = pgTable(
  'plan_amounts',
  {
    id: uuid().primaryKey().defaultRandom(),
    planMonthId: uuid()
      .notNull()
      .references(() => planMonths.id, { onDelete: 'cascade' }),
    itemId: uuid()
      .notNull()
      .references(() => planItems.id, { onDelete: 'cascade' }),
    plannedPesewas: pesewas().notNull(),
    sortOrder: integer().notNull().default(0)
  },
  table => [
    uniqueIndex('plan_amounts_month_item_idx').on(table.planMonthId, table.itemId),
    index('plan_amounts_item_idx').on(table.itemId),
    check('plan_amounts_not_negative', sql`${table.plannedPesewas} >= 0`)
  ]
)

/**
 * A transaction. The amount is a positive magnitude; whether it is money in or
 * out comes from its item's group. `occurredOn` is a calendar date, and it alone
 * decides which month the entry counts in.
 *
 * `goalId` marks savings put towards a goal. The goal's total reads this row, so
 * the money is recorded once and an edit here can never leave the goal behind.
 */
export const planEntries = pgTable(
  'plan_entries',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    itemId: uuid()
      .notNull()
      // No action, not restrict: still refuses to orphan an entry, but is checked
      // after the cascades from deleting a user have finished.
      .references(() => planItems.id, { onDelete: 'no action' }),
    // No action for the same reason: a goal with money in it cannot be deleted.
    goalId: uuid().references(() => goals.id, { onDelete: 'no action' }),
    amountPesewas: pesewas().notNull(),
    occurredOn: date({ mode: 'string' }).notNull(),
    note: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  table => [
    index('plan_entries_user_date_idx').on(table.userId, table.occurredOn.desc()),
    index('plan_entries_item_idx').on(table.itemId),
    index('plan_entries_goal_idx').on(table.goalId),
    check('plan_entries_amount_positive', sql`${table.amountPesewas} > 0`)
  ]
)
