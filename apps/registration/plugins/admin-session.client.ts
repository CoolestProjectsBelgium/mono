export default defineNuxtPlugin({
  name: 'admin-session',
  async setup() {
    await useAdminSession().refresh()
  },
})
