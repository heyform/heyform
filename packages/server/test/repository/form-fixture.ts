import { MongoFormRepository } from '../../src/repository/form/mongo-form.repository'

// Existing resolver tests assert the persisted Mongo updates. Route their in-memory
// update callbacks through the real adapter so they still exercise the entire write.
export function formWrites(fixture: {
  update?: (id: string, changes: any, conditions?: any) => Promise<unknown>
  updateMany?: (ids: string[], changes: any) => Promise<unknown>
}) {
  return new MongoFormRepository({
    updateMany: async ({ _id, version, status }, changes) => {
      if (version !== undefined) {
        const matched = await fixture.update(_id.$in[0], changes, { version, status })
        return { acknowledged: true, matchedCount: matched ? 1 : 0 }
      }
      if (fixture.updateMany) await fixture.updateMany(_id.$in, changes)
      else await fixture.update(_id.$in[0], changes)
      return { acknowledged: true }
    },
    updateOne: async ({ _id, ...conditions }, changes) => {
      await fixture.update(_id, changes, conditions)
      return { acknowledged: true, matchedCount: 1 }
    }
  } as any)
}
