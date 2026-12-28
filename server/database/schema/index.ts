/**
 * Schema barrel.
 *
 * `server/database/` is NOT an auto-imported directory, so the usual Nuxt rule
 * against barrel files doesn't apply here — and both `drizzle-kit` (which needs
 * one entry point to diff against) and the relational query builder (which needs
 * every table in one object) expect exactly this.
 */
export * from './auth'
export * from './profile'
export * from './planner'
export * from './goals'
/*
 * Tables from before the planner rebuild. No code reads them any more, but they
 * stay in the schema on purpose: removing them here would make the next
 * generated migration drop them, and people's history with them.
 */
export * from './accounts'
export * from './categories'
export * from './transactions'
export * from './budgets'
export * from './ai'
export * from './insights'
