import { z } from 'zod'
import { amountSchema, isoDateSchema, optionalTextSchema, positiveAmountSchema, textSchema, uuidSchema } from './common'
import { PLAN_GROUPS } from '../planner/plan'

export const planGroupSchema = z.enum(PLAN_GROUPS)
const itemNameSchema = textSchema(60, 'Name')

export const planMonthQuerySchema = z.object({ month: isoDateSchema.optional() })

/** Replaces a whole month's plan, so a save can never be half-applied. */
export const savePlanSchema = z.object({
  month: isoDateSchema,
  carryOver: z.boolean().default(false),
  items: z
    .array(z.object({
      /** Set for an item that already exists; its name may be changed. */
      id: uuidSchema.optional(),
      group: planGroupSchema,
      name: itemNameSchema,
      planned: amountSchema.refine(value => value >= 0, 'Amount cannot be negative')
    }))
    .max(150, 'That is more items than one month can hold')
    .superRefine((items, ctx) => {
      const seen = new Set<string>()
      items.forEach((item, index) => {
        const key = `${item.group}:${item.name.toLowerCase()}`
        if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', message: `"${item.name}" is already in this group`, path: [index, 'name'] })
        }
        seen.add(key)
      })
    })
})

export const copyPlanSchema = z.object({
  month: isoDateSchema,
  carryOver: z.boolean().default(false)
})

const newItemSchema = z.object({ group: planGroupSchema, name: itemNameSchema })

const entryFields = z.object({
  itemId: uuidSchema.optional(),
  /** Files the entry under an item made on the spot, for spending nobody planned. */
  newItem: newItemSchema.optional(),
  /** The goal this went towards. Savings only. */
  goalId: uuidSchema.nullish().transform(value => value ?? null),
  amount: positiveAmountSchema,
  occurredOn: isoDateSchema,
  note: optionalTextSchema(280)
})

/** Create and edit both send the whole entry, so they share one shape. */
export const entrySchema = entryFields.refine(
  value => (value.itemId === undefined) !== (value.newItem === undefined),
  { message: 'Choose what this was for', path: ['itemId'] }
)

export const entryQuerySchema = z.object({
  month: isoDateSchema.optional(),
  group: planGroupSchema.optional()
})

export type SavePlanInput = z.infer<typeof savePlanSchema>
export type CopyPlanInput = z.infer<typeof copyPlanSchema>
export type EntryInput = z.infer<typeof entrySchema>
