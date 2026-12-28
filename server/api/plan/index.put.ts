import { savePlanSchema } from '#shared/schemas/planner'
import { getMonthPlan, saveMonthPlan } from '../../services/planner'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const input = await parseBody(event, savePlanSchema)
  return withDomainErrors(async () => {
    await saveMonthPlan(useDb(), user.id, input)
    return getMonthPlan(useDb(), user.id, input.month)
  })
})
