<script setup lang="ts">
import { LogOut } from 'lucide-vue-next'
import { authClient } from '~/lib/auth-client'
import { toApiError } from '~/lib/errors'

useHead({ title: 'Settings — Jara' })

const { user, profile, refresh: refreshMe } = useCurrentUser()
// --- Profile ---------------------------------------------------------------
const displayName = ref(profile.value?.displayName ?? '')
const profileSaved = ref(false)
const profileError = ref('')
const profileFields = ref<Record<string, string>>({})
const profilePending = ref(false)

async function saveProfile() {
  profileError.value = ''
  profileFields.value = {}
  profileSaved.value = false
  profilePending.value = true
  try {
    await $fetch('/api/settings/profile', {
      method: 'PATCH',
      body: {
        displayName: displayName.value
      }
    })
    await refreshMe()
    profileSaved.value = true
  } catch (caught) {
    const apiError = toApiError(caught, 'Could not save your settings')
    profileError.value = apiError.message
    profileFields.value = apiError.fields
  } finally {
    profilePending.value = false
  }
}

const { confirm } = useConfirm()

async function signOut() {
  if (!await confirm({
    title: 'Sign out of Jara?',
    description: 'You will need your email and password to get back in.',
    confirmLabel: 'Sign out',
    icon: 'logout'
  })) return
  await authClient.signOut()
  await refreshMe()
  await navigateTo('/login')
}
</script>

<template>
  <div>
    <header>
      <p class="j-eyebrow">Preferences</p>
      <h1 class="j-h1" style="margin-top: 8px">Settings</h1>
      <p class="j-lede" style="margin-top: 14px">Your name and your login.</p>
    </header>

    <!-- Profile -->
    <section id="profile" class="j-section j-settings-section" aria-labelledby="set-profile">
      <h2 id="set-profile" class="j-h2" style="margin-bottom: 28px">About you</h2>

      <form class="j-settings-form" @submit.prevent="saveProfile">
        <label class="j-field">
          <span>Name</span>
          <input
            id="display-name"
            v-model="displayName"
            required
            :aria-invalid="Boolean(profileFields.displayName)"
            :aria-describedby="profileFields.displayName ? 'display-name-error' : undefined"
          >
        </label>
        <p v-if="profileFields.displayName" id="display-name-error" class="j-field-error">
          {{ profileFields.displayName }}
        </p>

        <div class="j-field">
          <span>Timezone</span>
          <p>{{ profile?.timezone }} <span class="j-small">— decides when your month starts and ends.</span></p>
        </div>

        <p v-if="profileError" class="j-field-error" role="alert">{{ profileError }}</p>
        <p v-else-if="profileSaved" class="j-status is-ok" style="margin-bottom: 16px">Saved.</p>

        <button type="submit" class="j-pill" :disabled="profilePending">
          {{ profilePending ? 'Saving…' : 'Save changes' }}
        </button>
      </form>
    </section>

    <!-- Login -->
    <section id="login" class="j-section j-settings-section" aria-labelledby="set-login">
      <h2 id="set-login" class="j-h2">Your login</h2>
      <p class="j-small" style="margin: 6px 0 22px">{{ user?.email }}</p>
      <button type="button" class="j-pill is-quiet" @click="signOut">
        <LogOut :size="16" aria-hidden="true" />
        Sign out
      </button>
    </section>
  </div>
</template>
