import { z } from 'zod'
import { textSchema } from './common'

/**
 * `timezone` is validated by asking the platform to use it, rather than against
 * a hardcoded list: the IANA database changes and the runtime's copy is the only
 * authority that matters for `todayInTimezone`.
 */
const timezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value })
      return true
    } catch {
      return false
    }
  }, 'Not a recognised timezone')

export const onboardingSchema = z.object({
  displayName: textSchema(60, 'Your name'),
  timezone: timezoneSchema.default('Africa/Accra')
})

export const updateProfileSchema = z
  .object({
    displayName: textSchema(60, 'Your name').optional(),
    timezone: timezoneSchema.optional()
  })
  .refine(value => Object.keys(value).length > 0, 'Nothing to update')

export type OnboardingInput = z.infer<typeof onboardingSchema>
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>
