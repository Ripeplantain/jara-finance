<script setup lang="ts">
import { ArrowLeftRight, CalendarDays, Plus, Settings, Target } from 'lucide-vue-next'

/** Three destinations, the same three on a phone's tab bar as in the top bar. */
const navItems = [
  { to: '/', label: 'This month', icon: CalendarDays, also: ['/plan'] },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/goals', label: 'Goals', icon: Target }
]

useIdleLogout()

const route = useRoute()
const { open: openAdd } = useAddTransaction()

function isActive(item: { to: string, also?: string[] }) {
  return route.path === item.to
    || (item.to !== '/' && route.path.startsWith(`${item.to}/`))
    || (item.also ?? []).includes(route.path)
}
const settingsActive = computed(() => route.path.startsWith('/settings'))
</script>

<template>
  <div class="j-app">
    <header class="j-top">
      <div class="j-top-inner">
        <NuxtLink to="/" class="j-mark" aria-label="Jara home">
          <JaraMark class="j-mark-glyph" />
          Jara
        </NuxtLink>
        <nav class="j-nav" aria-label="Main">
          <NuxtLink
            v-for="item in navItems"
            :key="item.to"
            :to="item.to"
            :aria-current="isActive(item) ? 'page' : undefined"
          >
            {{ item.label }}
          </NuxtLink>
        </nav>
        <div class="j-top-right">
          <button type="button" class="j-pill" aria-label="Add transaction" @click="openAdd()">
            <Plus :size="16" aria-hidden="true" />
            <span class="j-pill-long">Add transaction</span>
            <span class="j-pill-short">Add</span>
          </button>
          <ThemeMenu />
          <NuxtLink
            to="/settings"
            class="j-icon-link"
            :aria-current="settingsActive ? 'page' : undefined"
            aria-label="Settings"
          >
            <Settings :size="20" aria-hidden="true" />
          </NuxtLink>
        </div>
      </div>
    </header>

    <header class="j-mobile-head">
      <NuxtLink to="/" class="j-mark" aria-label="Jara home">
        <JaraMark class="j-mark-glyph" />
        Jara
      </NuxtLink>
      <div class="j-mobile-actions">
        <button type="button" class="j-pill" aria-label="Add transaction" @click="openAdd()">
          <Plus :size="16" aria-hidden="true" /> Add
        </button>
        <ThemeMenu />
        <NuxtLink
          to="/settings"
          class="j-icon-link"
          :aria-current="settingsActive ? 'page' : undefined"
          aria-label="Settings"
        >
          <Settings :size="20" aria-hidden="true" />
        </NuxtLink>
      </div>
    </header>

    <main class="j-main">
      <slot />
    </main>

    <nav class="j-tabbar" aria-label="Main">
      <NuxtLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        :aria-current="isActive(item) ? 'page' : undefined"
      >
        <component :is="item.icon" :size="21" :stroke-width="1.7" aria-hidden="true" />
        {{ item.label }}
      </NuxtLink>
    </nav>

    <ConfirmDialog />
    <AddTransactionSheet />
  </div>
</template>
