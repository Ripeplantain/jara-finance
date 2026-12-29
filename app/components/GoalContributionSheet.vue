<script setup lang="ts">
import { pesewasToAmountString } from '#shared/money/pesewas'
import { todayInTimezone } from '#shared/period/dates'
import { toApiError } from '~/lib/errors'

/** Adds money to a goal, or edits one existing contribution when `entry` is set. */
const props = defineProps<{
  open: boolean
  goal: { id: string, name: string } | null
  entry?: { id: string, amountPesewas: number, occurredOn: string, note: string | null } | null
}>()
const emit = defineEmits<{ close: [], saved: [] }>()

const { timezone } = useCurrentUser()
const { confirm } = useConfirm()

const editing = computed(() => Boolean(props.entry))
const amount = ref('')
const date = ref('')
const note = ref('')
const error = ref('')
const pending = ref(false)

watch(() => [props.open, props.entry?.id], () => {
  if (!props.open) return
  error.value = ''
  amount.value = props.entry ? pesewasToAmountString(props.entry.amountPesewas) : ''
  date.value = props.entry?.occurredOn ?? todayInTimezone(timezone.value)
  note.value = props.entry?.note ?? ''
}, { immediate: true })

async function run(action: () => Promise<unknown>, fallback: string) {
  error.value = ''
  pending.value = true
  try {
    await action()
    emit('saved')
  } catch (caught) {
    error.value = toApiError(caught, fallback).message
  } finally {
    pending.value = false
  }
}

function submit() {
  const body = { amount: amount.value, occurredOn: date.value, note: note.value || null }
  if (props.entry) {
    const { id } = props.entry
    return run(() => $fetch<unknown>(`/api/goals/entries/${id}`, { method: 'PATCH', body }), 'Could not save that change')
  }
  if (!props.goal) return
  const { id } = props.goal
  return run(() => $fetch<unknown>(`/api/goals/${id}/contribute`, { method: 'POST', body }), 'Could not record that')
}

async function remove() {
  const entry = props.entry
  if (!entry) return
  if (!await confirm({
    title: 'Delete this contribution?',
    description: 'It will no longer count towards this goal.',
    confirmLabel: 'Delete',
    tone: 'danger',
    icon: 'trash'
  })) return
  await run(() => $fetch<unknown>(`/api/goals/entries/${entry.id}`, { method: 'DELETE' }), 'Could not delete that')
}
</script>

<template>
  <SideSheet
    :open="open"
    :label="editing ? 'Edit contribution' : 'Add money to this goal'"
    @close="emit('close')"
  >
    <p class="j-eyebrow">{{ goal?.name }}</p>
    <h2 class="j-h2" style="margin: 8px 0 28px">
      {{ editing ? 'Edit this contribution' : 'Add money to this goal' }}
    </h2>

    <form @submit.prevent="submit">
      <label class="j-field">
        <span>Amount</span>
        <input id="contribution-amount" v-model="amount" class="big" inputmode="decimal" required placeholder="0.00">
      </label>
      <label class="j-field">
        <span>Date</span>
        <input id="contribution-date" v-model="date" type="date" required>
      </label>
      <label class="j-field">
        <span>Note (optional)</span>
        <input id="contribution-note" v-model="note">
      </label>

      <p v-if="!editing" class="j-small" style="margin-bottom: 20px">
        This does not come out of your month. If it should, add a Savings transaction and choose this goal there instead.
      </p>

      <p v-if="error" class="j-field-error" role="alert">{{ error }}</p>

      <button type="submit" class="j-pill" style="width: 100%" :disabled="pending">
        {{ pending ? 'Saving…' : editing ? 'Save changes' : 'Add money' }}
      </button>
    </form>

    <button
      v-if="editing"
      type="button"
      class="j-link"
      style="margin-top: 28px; color: var(--clay)"
      :disabled="pending"
      @click="remove"
    >
      Delete this contribution
    </button>
  </SideSheet>
</template>
