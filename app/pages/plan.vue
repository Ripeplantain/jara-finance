<script setup lang="ts">
import { ArrowLeft, Plus, X } from 'lucide-vue-next'
import { formatPesewas } from '#shared/money/format'
import { parseAmountToPesewas, pesewasToAmountString } from '#shared/money/pesewas'
import { PLAN_GROUP_LABELS, PLAN_GROUPS, summarisePlan, type PlanGroup } from '#shared/planner/plan'
import { toApiError } from '~/lib/errors'

const { currency } = useCurrentUser()
const { month } = useSelectedMonth(12)
const { data: plan, error: loadError } = await useFetch('/api/plan', { query: { month } })

useHead({ title: computed(() => `Plan ${plan.value?.monthLabel ?? ''} — Jara`) })

interface Row { key: number, id?: string, group: PlanGroup, name: string, amount: string }

let nextKey = 0
const rows = ref<Row[]>([])
const carryOver = ref(false)
const saving = ref(false)
const error = ref('')
const rowErrors = ref<Record<number, string>>({})

const blank = (group: PlanGroup): Row => ({ key: nextKey++, group, name: '', amount: '' })

watch(plan, (value) => {
  if (!value) return
  carryOver.value = value.carryOver
  // Unplanned items that already have money on them are offered too, at zero,
  // so planning a month part-way through does not mean retyping them.
  const filled = value.groups.flatMap(group => group.items.map((item): Row => ({
    key: nextKey++,
    id: item.id,
    group: group.group,
    name: item.name,
    amount: pesewasToAmountString(item.targetPesewas)
  })))
  rows.value = PLAN_GROUPS.flatMap((group) => {
    const own = filled.filter(row => row.group === group)
    return own.length > 0 ? own : [blank(group)]
  })
}, { immediate: true })

const rowsFor = (group: PlanGroup) => rows.value.filter(row => row.group === group)

async function addRow(group: PlanGroup) {
  const row = blank(group)
  rows.value.push(row)
  await nextTick()
  document.getElementById(`plan-name-${row.key}`)?.focus()
}

function removeRow(key: number) {
  rows.value = rows.value.filter(row => row.key !== key)
}

/** A half-typed amount counts as nothing until it is a real one; the server has the final say. */
function amountOf(row: Row): number {
  try {
    return Math.max(0, parseAmountToPesewas(row.amount))
  } catch {
    return 0
  }
}

const totals = computed(() => summarisePlan(
  rows.value.map(row => ({
    id: String(row.key), group: row.group, name: row.name, plannedPesewas: amountOf(row), actualPesewas: 0
  })),
  carryOver.value ? plan.value?.availableToCarryPesewas ?? 0 : 0
))
const plannedFor = (group: PlanGroup) => totals.value.groups.find(row => row.group === group)!.targetPesewas
const money = (value: number) => formatPesewas(value, { currency: currency.value, hideZeroDecimals: true })

async function save() {
  error.value = ''
  rowErrors.value = {}
  // Rows left completely blank are just unused space on the form.
  const used = rows.value.filter(row => row.name.trim() !== '' || row.amount.trim() !== '')
  saving.value = true
  try {
    await $fetch<unknown>('/api/plan', {
      method: 'PUT',
      body: {
        month: month.value,
        carryOver: carryOver.value,
        items: used.map(row => ({
          id: row.id,
          group: row.group,
          name: row.name,
          planned: row.amount.trim() === '' ? 0 : row.amount
        }))
      }
    })
    await navigateTo({ path: '/', query: { month: month.value.slice(0, 7) } })
  } catch (caught) {
    const apiError = toApiError(caught, 'Could not save this plan')
    error.value = apiError.message
    for (const [field, message] of Object.entries(apiError.fields)) {
      const row = used[Number(/^items\.(\d+)\./.exec(field)?.[1])]
      if (row) rowErrors.value[row.key] = message
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <NuxtLink :to="{ path: '/', query: { month: month.slice(0, 7) } }" class="j-gd-back">
      <ArrowLeft :size="16" aria-hidden="true" /> Back
    </NuxtLink>
    <h1 class="j-h1" style="margin-top: 20px">Plan {{ plan?.monthLabel }}</h1>

    <p v-if="loadError || !plan" class="status-strip status-strip-error" role="alert" style="margin-top: 32px">
      Could not load this plan. Try refreshing the page.
    </p>

    <form v-else class="j-plan-form" @submit.prevent="save">
      <label class="j-check">
        <input v-model="carryOver" type="checkbox">
        <span>
          Carry over what was left last month
          <span class="j-small j-num">({{ money(plan.availableToCarryPesewas) }})</span>
        </span>
      </label>

      <section
        v-for="group in PLAN_GROUPS"
        :key="group"
        class="j-plan-group"
        role="group"
        :aria-labelledby="`plan-${group}`"
      >
        <div class="head">
          <h2 :id="`plan-${group}`" class="j-serif">{{ PLAN_GROUP_LABELS[group] }}</h2>
          <p class="j-small j-num">{{ money(plannedFor(group)) }}</p>
        </div>
        <div v-for="row in rowsFor(group)" :key="row.key" class="j-plan-input">
          <input
            :id="`plan-name-${row.key}`"
            v-model="row.name"
            maxlength="60"
            placeholder="Name"
            :aria-label="`${PLAN_GROUP_LABELS[group]} name`"
            :aria-invalid="Boolean(rowErrors[row.key])"
          >
          <input
            v-model="row.amount"
            class="amount"
            inputmode="decimal"
            placeholder="0.00"
            :aria-label="`${row.name || PLAN_GROUP_LABELS[group]} amount`"
          >
          <button
            type="button"
            class="j-icon-link"
            :aria-label="`Remove ${row.name || 'this row'}`"
            @click="removeRow(row.key)"
          >
            <X :size="16" aria-hidden="true" />
          </button>
          <p v-if="rowErrors[row.key]" class="err" role="alert">{{ rowErrors[row.key] }}</p>
        </div>
        <button type="button" class="j-link" style="margin-top: 12px" @click="addRow(group)">
          <Plus :size="14" aria-hidden="true" /> Add to {{ PLAN_GROUP_LABELS[group].toLowerCase() }}
        </button>
      </section>

      <div class="j-plan-save">
        <p>
          <span class="j-small">Left if all goes to plan</span>
          <strong class="j-serif j-num" :class="{ 'is-short': totals.plannedLeftPesewas < 0 }">
            {{ money(totals.plannedLeftPesewas) }}
          </strong>
        </p>
        <button type="submit" class="j-pill" :disabled="saving">{{ saving ? 'Saving…' : 'Save plan' }}</button>
        <p v-if="error" class="err" role="alert">{{ error }}</p>
      </div>
    </form>
  </div>
</template>
