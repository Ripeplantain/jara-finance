import { entryQuerySchema } from '#shared/schemas/planner'
import { todayInTimezone } from '#shared/period/month'
import { listEntries } from '../../services/planner'

export default defineEventHandler(async (event) => {
  const { user, profile } = await requireProfile(event)
  const { month, group } = parseQuery(event, entryQuerySchema)
  return withDomainErrors(() =>
    listEntries(useDb(), user.id, month ?? todayInTimezone(profile.timezone), group)
  )
})
