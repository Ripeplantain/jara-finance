import { z } from 'zod'
import { isoDateSchema, optionalTextSchema, positiveAmountSchema, textSchema } from './common'

export const GOAL_STATUSES = ['active', 'achieved', 'archived'] as const
export type GoalStatus = (typeof GOAL_STATUSES)[number]

export const createGoalSchema = z.object({
  name: textSchema(80, 'Goal name'),
  target: positiveAmountSchema,
  // Null is allowed: "save GH₵5,000 eventually" is a real goal. Without a date
  // there is no suggested monthly contribution and the UI says so.
  targetDate: isoDateSchema.nullish().transform(value => value ?? null),
  /** What is already put aside. Recorded as a contribution dated today. */
  alreadySaved: positiveAmountSchema.nullish().transform(value => value ?? null)
})

export const updateGoalSchema = z
  .object({
    name: textSchema(80, 'Goal name').optional(),
    target: positiveAmountSchema.optional(),
    targetDate: isoDateSchema.nullish().transform(value => value ?? null).optional(),
    status: z.enum(GOAL_STATUSES).optional()
  })
  .refine(value => Object.keys(value).length > 0, 'Nothing to update')

export const contributeToGoalSchema = z.object({
  amount: positiveAmountSchema,
  occurredOn: isoDateSchema,
  note: optionalTextSchema(280)
})

/**
 * Edits one contribution. Missing fields are left alone, which is why the note
 * is `.optional()` on top of `optionalTextSchema`, which on its own turns a
 * missing value into null and would clear the note on every edit.
 */
export const updateGoalEntrySchema = z
  .object({
    amount: positiveAmountSchema.optional(),
    occurredOn: isoDateSchema.optional(),
    note: optionalTextSchema(280).optional()
  })
  .refine(value => Object.keys(value).length > 0, 'Nothing to update')

export type CreateGoalInput = z.infer<typeof createGoalSchema>
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>
export type UpdateGoalEntryInput = z.infer<typeof updateGoalEntrySchema>
export type ContributeToGoalInput = z.infer<typeof contributeToGoalSchema>
