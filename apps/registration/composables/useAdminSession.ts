import { resolveApiBase } from '~/utils/api-base'

export interface AdminSessionState {
  isAdmin: boolean
  email: string | null
}

/**
 * Whether this browser also has a staff (AdminJS) session. With one,
 * `POST /registration` activates a registration at once, without the
 * confirmation mail, so the app shows that it runs in admin mode.
 * Checked once at start-up by the admin-session plugin.
 */
export function useAdminSession() {
  const state = useState<AdminSessionState>('admin-session', () => ({
    isAdmin: false,
    email: null,
  }))

  async function refresh(): Promise<void> {
    const config = useRuntimeConfig()
    try {
      const session = await $fetch<{ isAdmin?: boolean, email?: string }>('/admin/session', {
        baseURL: resolveApiBase(config.public.apiBase as string),
        credentials: 'include',
      })
      state.value = {
        isAdmin: session?.isAdmin === true,
        email: session?.isAdmin === true && session.email ? session.email : null,
      }
    }
    catch {
      // An unreachable API must not claim admin mode.
      state.value = { isAdmin: false, email: null }
    }
  }

  return {
    isAdmin: computed(() => state.value.isAdmin),
    email: computed(() => state.value.email),
    refresh,
  }
}
