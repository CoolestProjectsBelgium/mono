<template>
  <div
    v-if="isAdmin"
    role="status"
    class="border-b border-sky-300 bg-sky-100 text-sky-950"
    data-testid="admin-mode-banner"
  >
    <p class="mx-auto max-w-5xl px-4 py-2 text-sm">
      {{ email ? $t('adminMode.banner', { email }) : $t('adminMode.bannerNoEmail') }}
    </p>
  </div>
</template>

<script setup lang="ts">
// Shown while this browser also has a staff (AdminJS) session: registrations
// submitted here are activated at once, without a confirmation mail.
const { isAdmin, email } = useAdminSession()
</script>
