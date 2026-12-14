import { describe, expect, it, beforeEach } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { setActivePinia, createPinia } from 'pinia'
import ImpersonationBanner from './ImpersonationBanner.vue'
import { mockFetch } from '~/tests/setup'

async function mountWith(session: { expires?: string, impersonatedBy?: string }) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const store = useAuthStore(pinia)
  if (session.expires) {
    store.setSession({
      api_key: '',
      expires: session.expires,
      language: 'nl',
      impersonatedBy: session.impersonatedBy,
    })
  }
  const wrapper = await mountSuspended(ImpersonationBanner, {
    global: { plugins: [pinia] },
  })
  return { wrapper, store }
}

describe('ImpersonationBanner', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('names the staff member during a session opened from the admin', async () => {
    const { wrapper } = await mountWith({
      expires: '2099-01-01T00:00:00.000Z',
      impersonatedBy: 'staff@example.test',
    })
    const banner = wrapper.get('[data-testid="impersonation-banner"]')
    expect(banner.text()).toContain('staff@example.test')
    expect(banner.text()).toContain('via de admin')
  })

  it('stays hidden for an ordinary login', async () => {
    const { wrapper } = await mountWith({ expires: '2099-01-01T00:00:00.000Z' })
    expect(wrapper.find('[data-testid="impersonation-banner"]').exists()).toBe(false)
  })

  it('stays hidden once the session has expired', async () => {
    const { wrapper } = await mountWith({
      expires: '2000-01-01T00:00:00.000Z',
      impersonatedBy: 'staff@example.test',
    })
    expect(wrapper.find('[data-testid="impersonation-banner"]').exists()).toBe(false)
  })

  it('logs out and clears the mark', async () => {
    mockFetch.mockImplementation((url: string) =>
      Promise.resolve(String(url).includes('csrf') ? { csrfToken: 'test-csrf' } : null),
    )
    const { wrapper, store } = await mountWith({
      expires: '2099-01-01T00:00:00.000Z',
      impersonatedBy: 'staff@example.test',
    })

    await wrapper.get('[data-testid="impersonation-logout"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/login/logout'),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(store.isLoggedIn).toBe(false)
    expect(store.impersonatedBy).toBeNull()
  })
})
