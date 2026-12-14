import { defineVitestConfig } from '@nuxt/test-utils/config'

export default defineVitestConfig({
  test: {
    environment: 'nuxt',
    environmentOptions: {
      nuxt: {
        domEnvironment: 'happy-dom',
        // Nuxt 4.7's deferred-prefetch plugin runs on an idle timer and can
        // fire after a test file's DOM is torn down (URL is not a constructor).
        overrides: {
          experimental: { deferPrefetchHints: false },
        },
      },
    },
    include: ['**/*.{test,spec}.ts'],
    setupFiles: ['./tests/setup.ts'],
  },
})
