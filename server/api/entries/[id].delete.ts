import { z } from 'zod'
import { uuidSchema } from '#shared/schemas/common'
import { deleteEntry } from '../../services/planner'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const { id } = parseParams(event, z.object({ id: uuidSchema }))
  return withDomainErrors(() => deleteEntry(useDb(), user.id, id))
})
