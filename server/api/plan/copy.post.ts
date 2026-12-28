import { copyPlanSchema } from '#shared/schemas/planner'
import { copyPreviousPlan, getMonthPlan } from '../../services/planner'

/** Starts a month from the latest earlier plan. */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const input = await parseBody(event, copyPlanSchema)
  return withDomainErrors(async () => {
    await copyPreviousPlan(useDb(), user.id, input)
    setResponseStatus(event, 201)
    return getMonthPlan(useDb(), user.id, input.month)
  })
})
