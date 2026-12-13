import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import ProjectList from '~/components/ProjectList.vue'
import type { EventguideProject } from '~/types/api'

const projects: EventguideProject[] = [
  {
    id: 1,
    name: 'Robot Dog',
    description: 'A walking robot',
    language: 'nl',
    tableNumber: 3,
    tableName: 'Tafel_03',
    participants: ['Alex Owner'],
    agreedToPhoto: true,
    thumbnailUrl: 'https://api.example/eventguide/attachments/1/thumbnail',
  },
]

describe('ProjectList', () => {
  it('opens the project from a ?project= deep link', async () => {
    const wrapper = mount(ProjectList, {
      props: { projects, focusProjectId: 1 },
      global: {
        stubs: {
          LanguageBadge: true,
          PhotoConsentIcon: true,
        },
      },
    })
    await nextTick()

    expect(wrapper.get('[data-testid="project-panel-1"]').text()).toContain('A walking robot')
    expect(wrapper.get('#project-1').exists()).toBe(true)
  })

  it('ignores a deep link to a project that is not listed', async () => {
    const wrapper = mount(ProjectList, {
      props: { projects, focusProjectId: 99 },
      global: {
        stubs: {
          LanguageBadge: true,
          PhotoConsentIcon: true,
        },
      },
    })
    await nextTick()

    expect(wrapper.find('[data-testid="project-panel-1"]').exists()).toBe(false)
  })

  it('expands a project accordion to show the description', async () => {
    const wrapper = mount(ProjectList, {
      props: { projects },
      global: {
        stubs: {
          LanguageBadge: true,
          PhotoConsentIcon: true,
        },
      },
    })

    expect(wrapper.get('[data-testid="project-list"]').text()).toContain('Robot Dog')
    expect(wrapper.find('[data-testid="project-panel-1"]').exists()).toBe(false)

    await wrapper.get('[data-testid="project-toggle-1"]').trigger('click')

    expect(wrapper.get('[data-testid="project-panel-1"]').text()).toContain('A walking robot')
  })

  it('uses object-contain for expanded project photos', async () => {
    const wrapper = mount(ProjectList, {
      props: { projects },
      global: {
        stubs: {
          LanguageBadge: true,
          PhotoConsentIcon: true,
        },
      },
    })

    await wrapper.get('[data-testid="project-toggle-1"]').trigger('click')

    const image = wrapper.get('[data-testid="project-panel-1"] img')
    expect(image.classes()).toContain('object-contain')
    expect(image.classes()).not.toContain('object-cover')
  })
})
