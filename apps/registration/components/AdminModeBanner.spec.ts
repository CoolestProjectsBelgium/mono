import { describe, expect, it, beforeEach } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import AdminModeBanner from './AdminModeBanner.vue'
import { mockFetch } from '~/tests/setup'

async function mountAfterCheck(response: unknown) {
  if (response instanceof Error) {
    mockFetch.mockRejectedValue(response)
  }
  else {
    mockFetch.mockResolvedValue(response)
  }
  await useAdminSession().refresh()
  return mountSuspended(AdminModeBanner)
}

describe('AdminModeBanner', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('shows admin mode with the staff email during a staff session', async () => {
    const wrapper = await mountAfterCheck({ isAdmin: true, email: 'staff@example.test' })
    expect(mockFetch).toHaveBeenCalledWith(
      '/admin/session',
      expect.objectContaining({ credentials: 'include' }),
    )
    const banner = wrapper.get('[data-testid="admin-mode-banner"]')
    expect(banner.text()).toContain('staff@example.test')
    expect(banner.text()).toContain('beheerder')
  })

  it('stays hidden without a staff session', async () => {
    const wrapper = await mountAfterCheck({ isAdmin: false })
    expect(wrapper.find('[data-testid="admin-mode-banner"]').exists()).toBe(false)
  })

  it('stays hidden when the API cannot be reached', async () => {
    await mountAfterCheck({ isAdmin: true, email: 'staff@example.test' })
    const wrapper = await mountAfterCheck(new Error('offline'))
    expect(wrapper.find('[data-testid="admin-mode-banner"]').exists()).toBe(false)
  })
})
