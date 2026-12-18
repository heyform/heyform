import axiosStatic from 'axios'
import { expect, test, vi } from 'vitest'

import { axios } from '../src/pages/form/Render/utils/axios'

vi.mock('js-cookie', () => ({ default: { get: () => 'anonymous' } }))

test('shows GraphQL input errors on HTTP 400 and preserves transport errors', async () => {
  const adapter = vi.fn()
  const client = axiosStatic.create({ adapter })
  const create = vi.spyOn(axiosStatic, 'create').mockReturnValue(client)
  try {
    const errors = [{ code: 'BAD_USER_INPUT', message: 'Invalid variable' }]
    adapter.mockRejectedValueOnce({ response: { status: 400, data: { errors } } })
    await expect(axios({})).rejects.toThrow('Invalid variable')

    const offline = new Error('Network error')
    adapter.mockRejectedValueOnce(offline)
    await expect(axios({})).rejects.toBe(offline)
  } finally {
    create.mockRestore()
  }
})
