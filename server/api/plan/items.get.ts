import { listPlanItems } from '../../services/planner'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  return { items: await listPlanItems(useDb(), user.id) }
})
