import { z } from 'zod'
import { uuidSchema } from '#shared/schemas/common'
import { entrySchema } from '#shared/schemas/planner'
import { updateEntry } from '../../services/planner'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const { id } = parseParams(event, z.object({ id: uuidSchema }))
  const input = await parseBody(event, entrySchema)
  return withDomainErrors(async () => ({ entry: await updateEntry(useDb(), user.id, id, input) }))
})
