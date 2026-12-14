import { describe, expect, it, beforeEach, vi } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createI18n } from 'vue-i18n'
import RegistrationSuccessPage from './success.vue'

const { navigateToMock, consumeRegistrationSuccessMock } = vi.hoisted(() => ({
  navigateToMock: vi.fn(),
  consumeRegistrationSuccessMock: vi.fn(),
}))

mockNuxtImport('navigateTo', () => navigateToMock)
vi.stubGlobal('useLocalePath', () => (path: string) => path)

vi.mock('~/utils/registration-success', () => ({
  consumeRegistrationSuccess: () => consumeRegistrationSuccessMock(),
}))

const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: {
    en: {
      registrationSuccess: {
        title: 'Check your email',
        body: 'We sent a confirmation link to {email}. Click the link in that email to continue.',
        spamHint: 'Also check your spam folder if you don\'t see the email.',
        loginCta: 'Login',
        homeCta: 'Back to homepage',
        adminTitle: 'Registration activated',
        adminBody: 'The account for {email} is active.',
        anotherCta: 'Register another participant',
      },
    },
  },
})

describe('registration success page', () => {
  beforeEach(() => {
    navigateToMock.mockReset()
    consumeRegistrationSuccessMock.mockReset()
  })

  it('redirects when flash is absent', async () => {
    consumeRegistrationSuccessMock.mockReturnValue(null)
    await mountSuspended(RegistrationSuccessPage, {
      global: { plugins: [i18n] },
    })
    await vi.waitFor(() => {
      expect(navigateToMock).toHaveBeenCalledWith('/registration')
    })
  })

  it('renders title and email when flash is present', async () => {
    consumeRegistrationSuccessMock.mockReturnValue({ email: 'you@example.com', activated: false })
    const wrapper = await mountSuspended(RegistrationSuccessPage, {
      global: { plugins: [i18n] },
    })
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Check your email')
      expect(wrapper.text()).toContain('you@example.com')
      expect(wrapper.text()).toContain('Also check your spam folder')
    })
    expect(navigateToMock).not.toHaveBeenCalled()
  })

  it('says the registration is active when staff registered it', async () => {
    consumeRegistrationSuccessMock.mockReturnValue({ email: 'kid@example.com', activated: true })
    const wrapper = await mountSuspended(RegistrationSuccessPage, {
      global: { plugins: [i18n] },
    })
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Registration activated')
      expect(wrapper.text()).toContain('kid@example.com')
      expect(wrapper.text()).toContain('Register another participant')
    })
    expect(wrapper.text()).not.toContain('Check your email')
  })
})
