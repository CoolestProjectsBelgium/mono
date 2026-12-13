<template>

  <div v-if="pending" class="flex h-full items-center justify-center text-gray-600">

    Loading map...

  </div>

  <div v-else-if="error" class="p-4 text-red-700">

    {{ error }}

  </div>

  <div v-else-if="data" class="h-full min-h-0">
    <ProjectMap
      :projects="data.projects"
      :floorplan-path="data.event.floorplanPath"
      :floorplan-version="data.event.floorplanVersion"
      :focus-project-id="focusProjectId"
    />
  </div>

</template>



<script setup lang="ts">

import { parseProjectQuery } from '~/utils/project-query'

const props = defineProps<{

  eventId?: number

}>()



const { pending, error, data, fetchProjects } = useEventguideProjects(props.eventId)

const route = useRoute()

const focusProjectId = computed(() => parseProjectQuery(route.query.project))



void fetchProjects()

</script>


