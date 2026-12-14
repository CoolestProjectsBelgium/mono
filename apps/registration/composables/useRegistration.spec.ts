import { describe, expect, it, beforeEach, vi } from 'vitest'
import { userFixture } from '~/fixtures/user'
import type { RegistrationFormState } from '~/utils/registration-payload'
import { callComposable } from '~/tests/composable-utils'
import { mockFetch } from '~/tests/setup'

const notifyMock = vi.fn()

vi.mock('~/composables/useNotification', () => ({
  useNotification: () => ({ notify: notifyMock }),
}))

const form: RegistrationFormState = {
  user: { ...userFixture },
  isOwnProject: true,
  ownProject: { project_name: 'P', project_descr: 'D', project_type: 'T', project_lang: 'nl' },
  otherProject: { project_code: '' },
  mandatoryApprovals: ['1'],
}

describe('useRegistration', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    notifyMock.mockReset()
  })

  it('POST /registration with correct body', async () => {
    mockFetch.mockResolvedValue({})
    const { submitRegistration } = await callComposable(() => useRegistration())
    const ok = await submitRegistration(form)
    expect(ok).toEqual({ ok: true, activated: false })
    expect(notifyMock).not.toHaveBeenCalled()
    expect(mockFetch).toHaveBeenCalledWith('/registration', expect.objectContaining({
      method: 'POST',
      body: expect.objectContaining({
        user: expect.objectContaining({ email: 'test@example.com' }),
        project: expect.objectContaining({ own_project: expect.any(Object) }),
      }),
    }))
  })

  it('reports a registration the API activated at once (staff session)', async () => {
    mockFetch.mockResolvedValue({ id: 12, email: 'test@example.com' })
    const { submitRegistration } = await callComposable(() => useRegistration())
    expect(await submitRegistration(form)).toEqual({ ok: true, activated: true })
  })

  it('GET /questions', async () => {
    mockFetch.mockResolvedValue([{ id: 1, name: 'q1', description: 'd', positive: 'y', negative: 'n' }])
    const { fetchQuestions } = await callComposable(() => useRegistration())
    const questions = await fetchQuestions()
    expect(questions).toHaveLength(1)
    expect(mockFetch).toHaveBeenCalledWith('/questions', expect.any(Object))
  })

  it('GET /dojos', async () => {
    mockFetch.mockResolvedValue([{ id: 1, name: 'Balen' }])
    const { fetchDojos } = await callComposable(() => useRegistration())
    const dojos = await fetchDojos()
    expect(dojos).toEqual([{ id: 1, name: 'Balen' }])
    expect(mockFetch).toHaveBeenCalledWith('/dojos', expect.any(Object))
  })
})
