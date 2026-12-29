<script setup lang="ts">
import { pesewasToAmountString } from '#shared/money/pesewas'
import { todayInTimezone } from '#shared/period/dates'
import { PLAN_GROUP_LABELS, PLAN_GROUPS, type PlanGroup } from '#shared/planner/plan'
import { toApiError } from '~/lib/errors'

/**
 * Records a transaction, or edits a saved one when `entry` is given.
 *
 * It loads the item list itself each time it is shown, so an item planned a
 * moment ago is always there to pick.
 */
const props = defineProps<{
  entry?: {
    id: string
    itemId: string
    group: PlanGroup
    amountPesewas: number
    occurredOn: string
    note: string | null
    goalId: string | null
  }
}>()
const emit = defineEmits<{ saved: [] }>()

const NEW_ITEM = 'new'
const { timezone } = useCurrentUser()

const group = ref<PlanGroup>(props.entry?.group ?? 'expenses')
const itemId = ref(props.entry?.itemId ?? '')
const newName = ref('')
const amount = ref(props.entry ? pesewasToAmountString(props.entry.amountPesewas) : '')
const occurredOn = ref(props.entry?.occurredOn ?? todayInTimezone(timezone.value))
const note = ref(props.entry?.note ?? '')

const goalId = ref(props.entry?.goalId ?? '')

const items = ref<Array<{ id: string, group: PlanGroup, name: string }>>([])
const goals = ref<Array<{ id: string, name: string, status: string }>>([])
const loading = ref(true)
const pending = ref(false)
const error = ref('')
const fields = ref<Record<string, string>>({})

const choices = computed(() => items.value.filter(item => item.group === group.value))
const naming = computed(() => itemId.value === NEW_ITEM)
// A finished goal is only offered on a transaction that already went towards it.
const goalChoices = computed(() => group.value !== 'savings'
  ? []
  : goals.value.filter(goal => goal.status === 'active' || goal.id === props.entry?.goalId))

function chooseGroup(next: PlanGroup) {
  group.value = next
  // An item belongs to one group, so the old choice no longer applies. With
  // nothing to pick from, go straight to naming one.
  itemId.value = choices.value.length === 0 ? NEW_ITEM : ''
  goalId.value = ''
  fields.value = {}
}

/**
 * Saving for "Laptop" is nearly always filed under "Laptop", so offer that. A
 * later goal replaces an earlier suggestion, but never what the user chose.
 */
let suggestion = ''
const chosenItem = () => naming.value ? `new:${newName.value}` : itemId.value
function suggestItem() {
  const goal = goals.value.find(candidate => candidate.id === goalId.value)
  const untouched = ['', 'new:', suggestion].includes(chosenItem())
  if (!goal || !untouched) return
  const match = choices.value.find(item => item.name.toLowerCase() === goal.name.toLowerCase())
  itemId.value = match?.id ?? NEW_ITEM
  newName.value = match ? '' : goal.name.slice(0, 60)
  suggestion = chosenItem()
}

onMounted(async () => {
  try {
    const [plan, saved] = await Promise.all([
      $fetch('/api/plan/items'),
      // A goal is optional, so failing to load them must not block the form. An
      // entry being edited keeps the goal it has.
      $fetch('/api/goals').catch(() => ({ goals: [] }))
    ])
    items.value = plan.items
    goals.value = saved.goals
    if (!props.entry && choices.value.length === 0) itemId.value = NEW_ITEM
  } catch {
    error.value = 'Could not load your items. Close this and try again.'
  } finally {
    loading.value = false
  }
  await nextTick()
  document.getElementById('amount')?.focus()
})

async function submit() {
  error.value = ''
  fields.value = {}
  pending.value = true
  try {
    await $fetch<unknown>(props.entry ? `/api/entries/${props.entry.id}` : '/api/entries', {
      method: props.entry ? 'PATCH' : 'POST',
      body: {
        ...(naming.value
          ? { newItem: { group: group.value, name: newName.value } }
          : { itemId: itemId.value }),
        amount: amount.value,
        occurredOn: occurredOn.value,
        note: note.value || null,
        goalId: goalId.value || null
      }
    })
    emit('saved')
  } catch (caught) {
    const apiError = toApiError(caught, 'Could not save that')
    error.value = apiError.message
    fields.value = apiError.fields
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div v-if="loading" class="flex flex-col gap-4" aria-label="Loading form">
    <div class="skeleton-line h-10 w-full" />
    <div class="skeleton-line h-10 w-full" />
    <div class="skeleton-line h-10 w-full" />
  </div>

  <form v-else @submit.prevent="submit">
    <label class="j-field">
      <span>Amount</span>
      <input id="amount" v-model="amount" class="big" inputmode="decimal" required placeholder="0.00">
    </label>
    <p v-if="fields.amount" class="j-field-error">{{ fields.amount }}</p>

    <div class="j-chips" role="group" aria-label="Group">
      <button
        v-for="option in PLAN_GROUPS"
        :key="option"
        type="button"
        class="j-chip"
        :aria-pressed="group === option"
        @click="chooseGroup(option)"
      >
        {{ PLAN_GROUP_LABELS[option] }}
      </button>
    </div>

    <template v-if="goalChoices.length > 0">
      <label class="j-field">
        <span>Goal (optional)</span>
        <select id="entry-goal" v-model="goalId" @change="suggestItem">
          <option value="">No goal</option>
          <option v-for="goal in goalChoices" :key="goal.id" :value="goal.id">{{ goal.name }}</option>
        </select>
      </label>
      <p v-if="fields.goalId" class="j-field-error">{{ fields.goalId }}</p>
    </template>

    <label class="j-field">
      <span>What for?</span>
      <select id="entry-item" v-model="itemId" required>
        <option value="" disabled>Choose one</option>
        <option v-for="item in choices" :key="item.id" :value="item.id">{{ item.name }}</option>
        <option :value="NEW_ITEM">Something new…</option>
      </select>
    </label>
    <label v-if="naming" class="j-field">
      <span>Name it</span>
      <input id="entry-new-item" v-model="newName" required maxlength="60">
    </label>
    <p v-if="fields['newItem.name'] || fields.itemId" class="j-field-error">
      {{ fields['newItem.name'] || fields.itemId }}
    </p>

    <label class="j-field">
      <span>Date</span>
      <input id="entry-date" v-model="occurredOn" type="date" required>
    </label>
    <p v-if="fields.occurredOn" class="j-field-error">{{ fields.occurredOn }}</p>

    <label class="j-field">
      <span>Note (optional)</span>
      <input id="entry-note" v-model="note" maxlength="280">
    </label>

    <p v-if="error" class="j-field-error" role="alert">{{ error }}</p>

    <button type="submit" class="j-pill" style="width: 100%" :disabled="pending">
      {{ pending ? 'Saving…' : entry ? 'Save changes' : 'Save' }}
    </button>
  </form>
</template>
