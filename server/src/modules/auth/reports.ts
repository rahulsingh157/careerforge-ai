import { randomUUID } from 'node:crypto'
import type { Connection } from 'mongoose'
import { z } from 'zod'

export const reportInput = z.strictObject({
  kind: z.enum(['plan', 'review', 'interview']),
  text: z.string().max(20_000).refine(value => value.trim().length > 0),
})

type Input = z.infer<typeof reportInput>
type Report = Input & { id: string; createdAt: string }
type Shelf = { _id: string; items: Report[] }

export function createReports(db: NonNullable<Connection['db']>) {
  const shelves = db.collection<Shelf>('workspace_reports')
  return {
    async list(owner: string) {
      return (await shelves.findOne({ _id: owner }))?.items ?? []
    },
    async save(owner: string, input: Input) {
      const item = { ...input, id: randomUUID(), createdAt: new Date().toISOString() }
      await shelves.updateOne({ _id: owner }, { $setOnInsert: { items: [] } }, { upsert: true })
      // Check capacity in the same atomic update as the append.
      const result = await shelves.updateOne(
        { _id: owner, 'items.19': { $exists: false } },
        { $push: { items: { $each: [item], $position: 0 } } },
      )
      return result.modifiedCount === 1
    },
    async remove(owner: string, id: string) {
      const result = await shelves.updateOne({ _id: owner }, { $pull: { items: { id } } })
      return result.modifiedCount === 1
    },
  }
}
