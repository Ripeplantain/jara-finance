<script setup lang="ts">
import { PLAN_GROUP_LABELS, PLAN_GROUPS, type PlanGroup } from '#shared/planner/plan'
import { toApiError } from '~/lib/errors'

useHead({ title: 'Transactions — Jara' })

const { open: openAdd } = useAddTransaction()
const { confirm } = useConfirm()
const { month, currentMonth, latestMonth } = useSelectedMonth(12)
const group = ref<PlanGroup>()

const { data, error: loadError, refresh } = await useFetch('/api/entries', { query: { month, group } })
const entries = computed(() => data.value?.entries ?? [])

const editing = ref<(typeof entries.value)[number] | null>(null)
const deleting = ref(false)
const deleteError = ref('')

function edit(entry: (typeof entries.value)[number]) {
  deleteError.value = ''
  editing.value = entry
}

async function onSaved() {
  editing.value = null
  await refresh()
}

async function remove() {
  const entry = editing.value
  if (!entry || !await confirm({
    title: 'Delete this transaction?',
    description: entry.goalName
      ? `It will come out of that month’s totals and out of ${entry.goalName}. This cannot be undone.`
      : 'It will come out of that month’s totals. This cannot be undone.',
    confirmLabel: 'Delete',
    tone: 'danger',
    icon: 'trash'
  })) return
  deleting.value = true
  deleteError.value = ''
  try {
    await $fetch<unknown>(`/api/entries/${entry.id}`, { method: 'DELETE' })
    await onSaved()
  } catch (caught) {
    deleteError.value = toApiError(caught, 'Could not delete that').message
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div>
    <header class="j-page-head">
      <h1 class="j-h1">Transactions</h1>
      <MonthSwitcher v-model="month" :max="latestMonth" :current="currentMonth" />
    </header>

    <div class="j-toggles" role="group" aria-label="Show" style="margin-top: 24px">
      <button type="button" class="j-toggle" :aria-pressed="group === undefined" @click="group = undefined">All</button>
      <button
        v-for="option in PLAN_GROUPS"
        :key="option"
        type="button"
        class="j-toggle"
        :aria-pressed="group === option"
        @click="group = option"
      >
        {{ PLAN_GROUP_LABELS[option] }}
      </button>
    </div>

    <p v-if="loadError || !data" class="status-strip status-strip-error" role="alert" style="margin-top: 32px">
      Could not load your transactions. Try refreshing the page.
    </p>

    <div v-else-if="entries.length === 0" class="j-empty">
      <p>Nothing here for {{ formatMonthHeading(month) }}.</p>
      <button type="button" class="j-pill" style="margin-top: 20px" @click="openAdd()">Add a transaction</button>
    </div>

    <section v-else aria-label="Transactions" style="margin-top: 32px">
      <p class="j-month-totals j-num" style="margin-bottom: 14px">
        <span v-if="data.moneyInPesewas > 0">In <b><MoneyAmount :pesewas="data.moneyInPesewas" size="plain" /></b></span>
        <span v-if="data.moneyOutPesewas > 0">Out <b><MoneyAmount :pesewas="data.moneyOutPesewas" size="plain" /></b></span>
      </p>
      <ul class="j-rows">
        <li v-for="entry in entries" :key="entry.id">
          <button type="button" class="j-row j-entry" aria-haspopup="dialog" @click="edit(entry)">
            <span class="s">{{ formatDayShort(entry.occurredOn) }}</span>
            <span class="min-w-0">
              <span class="t" style="display: block">{{ entry.itemName }}</span>
              <span class="s" style="display: block; overflow-wrap: anywhere">
                {{ PLAN_GROUP_LABELS[entry.group] }}<template v-if="entry.goalName"> · Goal: {{ entry.goalName }}</template><template v-if="entry.note"> · {{ entry.note }}</template>
              </span>
            </span>
            <MoneyAmount
              class="amt"
              :class="{ 'is-in': entry.group === 'income' }"
              size="plain"
              signed
              :pesewas="entry.group === 'income' ? entry.amountPesewas : -entry.amountPesewas"
            />
          </button>
        </li>
      </ul>
    </section>

    <SideSheet :open="editing !== null" label="Edit transaction" @close="editing = null">
      <template v-if="editing">
        <h2 class="j-h2" style="margin: 8px 0 28px">Edit transaction</h2>
        <TransactionForm :key="editing.id" :entry="editing" @saved="onSaved" />
        <p v-if="deleteError" class="j-field-error" role="alert" style="margin-top: 20px">{{ deleteError }}</p>
        <button
          type="button"
          class="j-link"
          style="margin-top: 28px; color: var(--clay)"
          :disabled="deleting"
          @click="remove"
        >
          Delete this transaction
        </button>
      </template>
    </SideSheet>
  </div>
</template>
