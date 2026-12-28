import { createGoalSchema } from '#shared/schemas/goals'
import { insertGoal } from '../../services/goals'

export default defineEventHandler(async (event) => {
  const { user, profile } = await requireProfile(event)
  const input = await parseBody(event, createGoalSchema)
  setResponseStatus(event, 201)
  return withDomainErrors(async () => ({ goal: await insertGoal(useDb(), user.id, profile.timezone, input) }))
})
