<template>
  <div
    v-if="visible"
    role="status"
    class="border-b border-amber-300 bg-amber-100 text-amber-950"
    data-testid="impersonation-banner"
  >
    <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
      <p>{{ $t('impersonation.banner', { staff: authStore.impersonatedBy }) }}</p>
      <button
        type="button"
        class="shrink-0 rounded-md border border-amber-400 bg-white px-3 py-1 font-semibold hover:bg-amber-50"
        data-testid="impersonation-logout"
        @click="onLogout"
      >
        {{ $t('impersonation.logout') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
// Shown while staff use a session opened with the admin's "Log in as user"
// action (POST /login reported `impersonatedBy`), so they don't mistake it
// for their own account. Logging out ends the participant session.
const authStore = useAuthStore()
const { logout } = useAuth()
const localePath = useLocalePath()

const visible = computed(() => authStore.isLoggedIn && Boolean(authStore.impersonatedBy))

async function onLogout() {
  await logout()
  await navigateTo(localePath('/'))
}
</script>
