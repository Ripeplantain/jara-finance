import { addPesewas, percentageOfPesewas, subtractPesewas, sumPesewas } from '../money/pesewas'
import { deriveProgress, type Progress } from '../money/progress'
import { addMonths, type IsoDate } from '../period/dates'

/**
 * The month's arithmetic: five groups, planned against actual, and what is left.
 * Pure, so every rule here is unit-tested without a database.
 */

export const PLAN_GROUPS = ['income', 'bills', 'expenses', 'savings', 'debt'] as const
export type PlanGroup = (typeof PLAN_GROUPS)[number]

export const PLAN_GROUP_LABELS: Record<PlanGroup, string> = {
  income: 'Income',
  bills: 'Bills',
  expenses: 'Expenses',
  savings: 'Savings',
  debt: 'Debt'
}

export interface PlanItemInput {
  id: string
  group: PlanGroup
  name: string
  /** Null when money moved on an item nobody planned for this month. */
  plannedPesewas: number | null
  actualPesewas: number
}

export interface PlanLine extends Progress {
  id: string
  name: string
  isPlanned: boolean
}

export interface PlanGroupSummary extends Progress {
  group: PlanGroup
  label: string
  items: PlanLine[]
}

export interface SpendingShare {
  id: string
  name: string
  group: PlanGroup
  amountPesewas: number
  percentOfTotal: number
}

export interface PlanSummary {
  groups: PlanGroupSummary[]
  carriedPesewas: number
  moneyInPesewas: number
  moneyOutPesewas: number
  /** carried + money in − money out. The headline figure. */
  leftPesewas: number
  /** The same sum on planned amounts: what would be left if all goes to plan. */
  plannedLeftPesewas: number
  /** Everything that went out this month, largest first. */
  breakdown: SpendingShare[]
}

export function summarisePlan(items: PlanItemInput[], carriedPesewas: number): PlanSummary {
  const groups = PLAN_GROUPS.map((group): PlanGroupSummary => {
    const own = items.filter(item => item.group === group)
    return {
      group,
      label: PLAN_GROUP_LABELS[group],
      items: own.map(item => ({
        id: item.id,
        name: item.name,
        isPlanned: item.plannedPesewas !== null,
        ...deriveProgress(item.actualPesewas, item.plannedPesewas ?? 0)
      })),
      ...deriveProgress(
        sumPesewas(own.map(item => item.actualPesewas)),
        sumPesewas(own.map(item => item.plannedPesewas ?? 0))
      )
    }
  })

  const income = groups.find(group => group.group === 'income')!
  const out = groups.filter(group => group.group !== 'income')
  const moneyOutPesewas = sumPesewas(out.map(group => group.actualPesewas))

  return {
    groups,
    carriedPesewas,
    moneyInPesewas: income.actualPesewas,
    moneyOutPesewas,
    leftPesewas: subtractPesewas(addPesewas(carriedPesewas, income.actualPesewas), moneyOutPesewas),
    plannedLeftPesewas: subtractPesewas(
      addPesewas(carriedPesewas, income.targetPesewas),
      sumPesewas(out.map(group => group.targetPesewas))
    ),
    breakdown: items
      .filter(item => item.group !== 'income' && item.actualPesewas > 0)
      .map(item => ({
        id: item.id,
        name: item.name,
        group: item.group,
        amountPesewas: item.actualPesewas,
        percentOfTotal: percentageOfPesewas(item.actualPesewas, moneyOutPesewas)
      }))
      .sort((a, b) => b.amountPesewas - a.amountPesewas)
  }
}

/**
 * What `month` brings in from earlier months.
 *
 * A month that carries over takes everything the previous month had left, which
 * itself includes whatever *that* month carried. The chain stops at the first
 * month that does not carry over.
 */
export function carriedInto(
  month: IsoDate,
  carryingMonths: ReadonlySet<IsoDate>,
  netByMonth: ReadonlyMap<IsoDate, number>
): number {
  let carried = 0
  let current = month
  while (carryingMonths.has(current)) {
    current = addMonths(current, -1)
    carried = addPesewas(carried, netByMonth.get(current) ?? 0)
  }
  return carried
}
