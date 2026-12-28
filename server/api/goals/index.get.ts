import { queryGoals } from '../../services/goals'

export default defineEventHandler(async (event) => {
  const { user, profile } = await requireProfile(event)
  return withDomainErrors(async () => ({ goals: await queryGoals(useDb(), user.id, profile.timezone) }))
})
