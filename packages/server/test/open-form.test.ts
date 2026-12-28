import assert from 'assert'

process.env.FORM_ENCRYPTION_KEY ||= 'test-form-encryption-key'

async function testVisitCapStillIssuesOpenTokens() {
  const { OpenFormResolver } = await import('../src/resolver/endpoint/open-form.resolver')
  const { aesDecryptObject } = await import('../src/utils')
  const counts = new Map<string, number>()
  const visits: string[] = []
  let unavailable = false
  const resolver = new OpenFormResolver(
    { findById: async (id: string) => ({ id, settings: { active: true } }) } as any,
    { updateTotalVisits: async (id: string) => visits.push(id) } as any,
    {
      incrementWithExpiry: async (key: string, ttl: string) => {
        if (unavailable) throw new Error('Redis unavailable')
        assert.strictEqual(ttl, '1h')
        const count = (counts.get(key) ?? 0) + 1
        counts.set(key, count)
        return count
      }
    } as any
  )

  for (let i = 0; i < 31; i++) {
    const token = await resolver.openForm('192.0.2.1', { formId: 'form' })
    assert.strictEqual(aesDecryptObject(token, process.env.FORM_ENCRYPTION_KEY).formId, 'form')
  }
  assert.strictEqual(visits.length, 30)
  await resolver.openForm('192.0.2.2', { formId: 'form' })
  await resolver.openForm('192.0.2.1', { formId: 'other' })
  assert.deepStrictEqual(visits.slice(30), ['form', 'other'])

  unavailable = true
  assert.ok(await resolver.openForm('192.0.2.3', { formId: 'form' }))
  assert.strictEqual(visits.length, 32)
}

testVisitCapStillIssuesOpenTokens().catch(error => {
  console.error(error)
  process.exitCode = 1
})
