<script setup lang="ts">
import { formatPercentage, formatPesewas } from '#shared/money/format'
import type { PlanGroupSummary, PlanLine } from '#shared/planner/plan'
import { toApiError } from '~/lib/errors'

useHead({ title: 'This month — Jara' })

const { currency } = useCurrentUser()
const { open: openAdd } = useAddTransaction()
// A year ahead: planning next month before it starts is the point.
const { month, currentMonth, latestMonth } = useSelectedMonth(12)

const { data: plan, error: loadError, refresh } = await useFetch('/api/plan', { query: { month } })

const money = (value: number) =>
  formatPesewas(value, { currency: currency.value, hideZeroDecimals: true })

const planLink = computed(() => ({ path: '/plan', query: { month: month.value.slice(0, 7) } }))
const isEmpty = computed(() =>
  plan.value && !plan.value.exists && plan.value.moneyInPesewas === 0 && plan.value.moneyOutPesewas === 0
)
const shownGroups = computed(() => plan.value?.groups.filter(group => group.items.length > 0) ?? [])

const copying = ref(false)
const copyError = ref('')
async function copyPrevious() {
  copyError.value = ''
  copying.value = true
  try {
    await $fetch<unknown>('/api/plan/copy', { method: 'POST', body: { month: month.value } })
    await refresh()
  } catch (caught) {
    copyError.value = toApiError(caught, 'Could not copy that month').message
  } finally {
    copying.value = false
  }
}

/** Going past the plan is only a problem for bills and expenses; elsewhere it is good news. */
const isCost = (group: string) => group === 'bills' || group === 'expenses'

function standing(group: string, line: Pick<PlanLine, 'actualPesewas' | 'targetPesewas' | 'remainingPesewas'>) {
  if (line.targetPesewas === 0) return line.actualPesewas > 0 ? 'Not planned' : ''
  if (line.remainingPesewas === 0) return 'As planned'
  const difference = money(Math.abs(line.remainingPesewas))
  if (line.remainingPesewas < 0) return `${difference} ${isCost(group) ? 'over' : 'more than planned'}`
  return `${difference} ${isCost(group) ? 'left' : 'to go'}`
}

function fillClass(group: PlanGroupSummary) {
  return { 'is-over': isCost(group.group) && group.isOver }
}
</script>

<template>
  <div>
    <div class="j-section-head" style="margin-bottom: 8px">
      <MonthSwitcher v-model="month" :max="latestMonth" :current="currentMonth" />
      <NuxtLink v-if="plan?.exists" :to="planLink" class="j-link">Edit plan</NuxtLink>
    </div>

    <p v-if="loadError || !plan" class="status-strip status-strip-error" role="alert" style="margin-top: 32px">
      Could not load this month. Try refreshing the page.
    </p>

    <section v-else-if="isEmpty" class="j-empty" aria-labelledby="month-title">
      <h1 id="month-title" class="j-h1">Plan {{ plan.monthLabel }}</h1>
      <p class="j-lede" style="margin-top: 14px">
        List what you expect to earn and spend. Then log transactions as they happen and see what is left.
      </p>
      <div class="j-actions">
        <button v-if="plan.copyFrom" type="button" class="j-pill" :disabled="copying" @click="copyPrevious">
          {{ copying ? 'Copying…' : `Copy ${plan.copyFrom.label}` }}
        </button>
        <NuxtLink :to="planLink" class="j-pill" :class="{ 'is-quiet': plan.copyFrom }">
          {{ plan.copyFrom ? 'Start fresh' : 'Make a plan' }}
        </NuxtLink>
      </div>
      <p v-if="copyError" class="j-field-error" role="alert" style="margin-top: 16px">{{ copyError }}</p>
    </section>

    <template v-else>
      <section aria-labelledby="month-title">
        <h1 id="month-title" class="j-eyebrow" style="margin-top: 28px">Left in {{ plan.monthLabel }}</h1>
        <MoneyAmount :pesewas="plan.leftPesewas" size="display" />
        <dl class="j-figures j-num">
          <div v-if="plan.carryOver">
            <dt>Carried over</dt>
            <dd>{{ money(plan.carriedPesewas) }}</dd>
          </div>
          <div>
            <dt>Money in</dt>
            <dd>{{ money(plan.moneyInPesewas) }}</dd>
          </div>
          <div>
            <dt>Money out</dt>
            <dd>{{ money(plan.moneyOutPesewas) }}</dd>
          </div>
          <div v-if="plan.exists">
            <dt>Left if all goes to plan</dt>
            <dd>{{ money(plan.plannedLeftPesewas) }}</dd>
          </div>
        </dl>
        <p v-if="!plan.exists" class="j-small">
          {{ plan.monthLabel }} has no plan yet. <NuxtLink :to="planLink" class="j-link">Make a plan</NuxtLink>
        </p>
        <p v-else-if="plan.moneyInPesewas === 0 && plan.moneyOutPesewas === 0" class="j-small">
          Nothing logged yet.
          <button type="button" class="j-link" @click="openAdd()">Add your first transaction</button>
        </p>
      </section>

      <section class="j-section" aria-labelledby="month-groups">
        <h2 id="month-groups" class="j-h2" style="margin-bottom: 28px">Plan and actual</h2>
        <div class="j-groups">
          <article v-for="group in shownGroups" :key="group.group" class="j-group" :aria-labelledby="`group-${group.group}`">
            <div class="j-bud-line">
              <h3 :id="`group-${group.group}`" class="j-serif" style="font-size: 1.4rem">{{ group.label }}</h3>
              <span class="j-num">
                <strong>{{ money(group.actualPesewas) }}</strong>
                <span class="j-small"> of {{ money(group.targetPesewas) }}</span>
              </span>
            </div>
            <div class="j-track j-group-track" aria-hidden="true">
              <div class="fill" :class="fillClass(group)" :style="{ width: `${group.percentForBar}%` }" />
            </div>
            <ul class="j-rows">
              <li v-for="line in group.items" :key="line.id" class="j-plan-row">
                <span class="n">{{ line.name }}</span>
                <span class="a j-num">
                  {{ money(line.actualPesewas) }}
                  <span v-if="line.isPlanned" class="j-small"> of {{ money(line.targetPesewas) }}</span>
                </span>
                <span class="s" :class="{ 'is-over': isCost(group.group) && line.isOver }">
                  {{ standing(group.group, line) }}
                </span>
              </li>
            </ul>
          </article>
        </div>
      </section>

      <section v-if="plan.breakdown.length > 0" class="j-section" aria-labelledby="month-breakdown">
        <h2 id="month-breakdown" class="j-h2" style="margin-bottom: 28px">Where it went</h2>
        <ul class="j-shares">
          <li v-for="row in plan.breakdown" :key="row.id">
            <span class="n">{{ row.name }}</span>
            <span class="j-slim" aria-hidden="true"><i :style="{ width: `${row.percentOfTotal}%` }" /></span>
            <span class="j-small j-num">{{ formatPercentage(row.percentOfTotal) }}</span>
            <span class="j-amt">{{ money(row.amountPesewas) }}</span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
