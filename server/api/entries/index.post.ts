import { entrySchema } from '#shared/schemas/planner'
import { createEntry } from '../../services/planner'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const input = await parseBody(event, entrySchema)
  return withDomainErrors(async () => {
    const entry = await createEntry(useDb(), user.id, input)
    setResponseStatus(event, 201)
    return { entry }
  })
})
