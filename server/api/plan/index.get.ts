import { planMonthQuerySchema } from '#shared/schemas/planner'
import { todayInTimezone } from '#shared/period/month'
import { getMonthPlan } from '../../services/planner'

/** A month's plan with live actuals. A month with no plan is a normal answer, not a 404. */
export default defineEventHandler(async (event) => {
  const { user, profile } = await requireProfile(event)
  const { month } = parseQuery(event, planMonthQuerySchema)
  return withDomainErrors(() =>
    getMonthPlan(useDb(), user.id, month ?? todayInTimezone(profile.timezone))
  )
})
