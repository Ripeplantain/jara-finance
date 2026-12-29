import { expect, test, type Page } from '@playwright/test'

/**
 * A new user's path through the app: sign up, onboard, plan a month, record
 * money, see it counted.
 *
 * Each run creates its own account, so the suite is repeatable against a
 * database that already has data in it.
 */

function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
}

const PASSWORD = 'salo-e2e-password'
const SIGNED_IN_ROUTES = ['/', '/plan', '/transactions', '/goals', '/settings']

/** A month `offset` months from now: URL key, a mid-month date, and its heading. */
function monthOffset(offset: number) {
  const now = new Date()
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 15))
  return {
    key: date.toISOString().slice(0, 7),
    date: date.toISOString().slice(0, 10),
    heading: date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  }
}

/**
 * Navigate, then wait until Vue has hydrated.
 *
 * Filling a field before hydration is worse than useless: the value lands in
 * the DOM, and hydration then patches the input back to the component's empty
 * state. The form ends up visibly filled but empty as far as Vue is concerned,
 * so `required` silently blocks submission and the test fails with no error on
 * screen. Every navigation goes through here.
 */
async function gotoReady(page: Page, path: string) {
  await page.goto(path)
  await page.waitForFunction(() =>
    Boolean((document.querySelector('#__nuxt') as (HTMLElement & { __vue_app__?: unknown }) | null)?.__vue_app__)
  )
  await page.waitForLoadState('networkidle')
}

async function signUp(page: Page): Promise<string> {
  const email = uniqueEmail()

  await gotoReady(page, '/signup')
  await page.getByLabel('Name').fill('Ama E2E')
  await page.getByLabel('Email').fill(email)
  // Exact: the field's "Show password" toggle would otherwise match too.
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()

  // A brand-new account has no profile, so the middleware sends them here.
  await expect(page).toHaveURL(/\/onboarding/)
  return email
}

async function completeOnboarding(page: Page) {
  await page.getByLabel('What should Jara call you?').fill('Ama')
  await page.getByRole('button', { name: 'Start using Jara' }).click()
  await expect(page).toHaveURL('/')
}

/** Records a transaction under a brand-new item, from whichever page is open. */
async function addEntry(page: Page, group: string, name: string, amount: string) {
  await page.getByRole('button', { name: 'Add transaction' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Add transaction' })
  await sheet.getByLabel('Amount').fill(amount)
  await sheet.getByRole('button', { name: group, exact: true }).click()
  await sheet.getByLabel('What for?').selectOption({ label: 'Something new…' })
  await sheet.getByLabel('Name it').fill(name)
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet).toBeHidden()
}

async function planMonth(page: Page, rows: Array<[group: string, name: string, amount: string]>) {
  for (const [group, name, amount] of rows) {
    const section = page.getByRole('group', { name: group, exact: true })
    await section.getByLabel(`${group} name`).last().fill(name)
    await section.getByLabel(`${name} amount`).fill(amount)
  }
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('heading', { name: 'Plan and actual' })).toBeVisible()
}

test.describe('auth gate', () => {
  test('sends an anonymous visitor to sign in and remembers where they were going', async ({
    page
  }) => {
    await page.goto('/goals')
    await expect(page).toHaveURL(/\/login\?redirect=\/goals/)
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  })

  test('refuses an unknown sign-in without revealing whether the email exists', async ({
    page
  }) => {
    await gotoReady(page, '/login')
    await page.getByLabel('Email').fill('nobody@example.test')
    await page.getByLabel('Password', { exact: true }).fill('definitely-not-the-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page).toHaveURL(/\/login/)
  })
})

test.describe('a new user plans a month', () => {
  test('plans, records money, and sees what is left', async ({ page }) => {
    await signUp(page)
    await completeOnboarding(page)
    await page.getByRole('link', { name: 'Make a plan' }).click()
    await planMonth(page, [['Income', 'Salary', '5000'], ['Bills', 'Rent', '1200'], ['Expenses', 'Food', '300']])

    await expect(page.locator('.j-hero-fig')).toHaveText('GH₵0.00')
    await addEntry(page, 'Income', 'Salary', '5000')
    await expect(page.locator('.j-hero-fig')).toHaveText('GH₵5,000.00')
    await addEntry(page, 'Expenses', 'Food', '387.40')

    // 5,000 − 387.40, without a reload.
    await expect(page.locator('.j-hero-fig')).toHaveText('GH₵4,612.60')
    // Overspending is named in words, not by colour alone.
    await expect(page.locator('.j-plan-row', { hasText: 'Food' })).toContainText('GH₵87.40 over')
    await expect(page.locator('.j-plan-row', { hasText: 'Rent' })).toContainText('GH₵1,200 left')
  })

  test('copies the plan into next month and carries over what was left', async ({ page }) => {
    await signUp(page)
    await completeOnboarding(page)
    await addEntry(page, 'Income', 'Salary', '1000')
    await page.getByRole('link', { name: 'Make a plan' }).click()
    await planMonth(page, [['Bills', 'Rent', '400']])

    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(page).toHaveURL(new RegExp(`month=${monthOffset(1).key}`))
    await page.getByRole('button', { name: /^Copy / }).click()
    await expect(page.locator('.j-plan-row', { hasText: 'Rent' })).toContainText('GH₵400 left')

    await page.getByRole('link', { name: 'Edit plan' }).click()
    await page.getByLabel(/Carry over what was left/).check()
    await page.getByRole('button', { name: 'Save plan' }).click()
    await expect(page.locator('.j-hero-fig')).toHaveText('GH₵1,000.00')
  })
})

test.describe('every page renders for a signed-in user', () => {
  test('renders every route at 1440x900 in light mode without errors or overflow', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => localStorage.setItem('salo-theme', 'light'))

    await signUp(page)
    await completeOnboarding(page)

    for (const path of SIGNED_IN_ROUTES) {
      await gotoReady(page, path)
      await expect(page.locator('h1')).toBeVisible()
      await expect(page.locator('html')).not.toHaveClass(/dark/)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      expect(errors).toEqual([])
    }
  })

  test('renders every route at 390x844 in dark mode without errors or overflow', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => localStorage.setItem('salo-theme', 'dark'))

    await signUp(page)
    await completeOnboarding(page)

    for (const path of SIGNED_IN_ROUTES) {
      await gotoReady(page, path)
      await expect(page.locator('h1')).toBeVisible()
      await expect(page.locator('html')).toHaveClass(/dark/)
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      expect(errors).toEqual([])
    }
  })
})

test.describe('transactions', () => {
  test('editing a date moves the transaction into that month', async ({ page }) => {
    const previous = monthOffset(-1)
    await signUp(page)
    await completeOnboarding(page)
    await gotoReady(page, '/transactions')
    await addEntry(page, 'Expenses', 'Move Me', '50')

    await page.locator('.j-entry', { hasText: 'Move Me' }).click()
    const sheet = page.getByRole('dialog', { name: 'Edit transaction' })
    await sheet.getByLabel('Date').fill(previous.date)
    await sheet.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.locator('.j-entry')).toHaveCount(0)

    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(page.locator('.j-month-name')).toHaveText(previous.heading)
    await expect(page.locator('.j-entry', { hasText: 'Move Me' })).toBeVisible()
  })

  test('deleting asks first, cancel keeps it, confirm removes it', async ({ page }) => {
    await signUp(page)
    await completeOnboarding(page)
    await gotoReady(page, '/transactions')
    await addEntry(page, 'Expenses', 'Delete Me', '25')
    const row = page.locator('.j-entry', { hasText: 'Delete Me' })

    await row.click()
    await page.getByRole('button', { name: 'Delete this transaction' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Delete this transaction?' })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(row).toHaveCount(1)

    await page.getByRole('button', { name: 'Delete this transaction' }).click()
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(row).toHaveCount(0)
  })
})

test.describe('goals', () => {
  test('creates a goal, adds money, and fixes a contribution', async ({ page }) => {
    await signUp(page)
    await completeOnboarding(page)
    await gotoReady(page, '/goals')
    await page.getByRole('button', { name: 'New goal' }).click()
    const form = page.getByRole('dialog', { name: 'New goal' })
    await form.getByLabel('What for?').fill('Laptop')
    await form.getByLabel('Target amount').fill('5000')
    await form.getByLabel('Already saved (optional)').fill('500')
    await form.getByRole('button', { name: 'Create goal' }).click()

    const goal = page.locator('article').filter({ hasText: 'Laptop' })
    await goal.getByRole('button', { name: 'Add money' }).click()
    const sheet = page.getByRole('dialog', { name: 'Add money to this goal' })
    await sheet.getByLabel('Amount').fill('200')
    await sheet.getByRole('button', { name: 'Add money' }).click()
    await expect(goal.getByText('GH₵700.00')).toBeVisible()

    await page.getByRole('link', { name: 'Details and edit' }).click()
    await page.locator('.j-gd-entry', { hasText: 'Already saved' }).click()
    const entry = page.getByRole('dialog', { name: 'Edit contribution' })
    await entry.getByLabel('Amount').fill('750')
    await entry.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.locator('.j-gd-saved')).toContainText('950')
  })
})

test.describe('saving towards a goal', () => {
  test('one savings transaction updates the month and the goal', async ({ page }) => {
    await signUp(page)
    await completeOnboarding(page)
    await gotoReady(page, '/goals')
    await page.getByRole('button', { name: 'New goal' }).click()
    const form = page.getByRole('dialog', { name: 'New goal' })
    await form.getByLabel('What for?').fill('Laptop')
    await form.getByLabel('Target amount').fill('5000')
    await form.getByRole('button', { name: 'Create goal' }).click()
    await expect(form).toBeHidden()
    await page.request.post('/api/goals', { data: { name: 'Phone', target: '900' } })

    await gotoReady(page, '/')
    await addEntry(page, 'Income', 'Salary', '1000')
    await page.getByRole('button', { name: 'Add transaction' }).first().click()
    const sheet = page.getByRole('dialog', { name: 'Add transaction' })
    await sheet.getByLabel('Amount').fill('300')
    await expect(sheet.getByLabel('Goal (optional)')).toHaveCount(0)
    await sheet.getByRole('button', { name: 'Savings', exact: true }).click()
    await sheet.getByLabel('Goal (optional)').selectOption({ label: 'Phone' })
    await expect(sheet.getByLabel('Name it')).toHaveValue('Phone')
    // Changing the goal changes the suggestion with it.
    await sheet.getByLabel('Goal (optional)').selectOption({ label: 'Laptop' })
    // The goal's own name is offered, so there is nothing more to type.
    await expect(sheet.getByLabel('Name it')).toHaveValue('Laptop')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(sheet).toBeHidden()
    await expect(page.locator('.j-hero-fig')).toHaveText('GH₵700.00')

    await page.getByRole('link', { name: 'Goals' }).first().click()
    await expect(page.locator('article').filter({ hasText: 'Laptop' })).toContainText('GH₵300.00')
    await page.getByRole('link', { name: 'Laptop', exact: true }).click()
    await page.getByRole('link', { name: /From your transactions/ }).click()
    await expect(page).toHaveURL(/\/transactions/)
    await expect(page.locator('.j-entry', { hasText: 'Goal: Laptop' })).toBeVisible()

    // Changing the transaction changes the goal.
    await page.locator('.j-entry', { hasText: 'Goal: Laptop' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit transaction' })
    await expect(edit.getByLabel('Goal (optional)')).toHaveValue(/.+/)
    await edit.getByLabel('Amount').fill('450')
    await edit.getByRole('button', { name: 'Save changes' }).click()
    await expect(edit).toBeHidden()
    await gotoReady(page, '/goals')
    await expect(page.locator('article').filter({ hasText: 'Laptop' })).toContainText('GH₵450.00')
  })
})

test('the transaction form still works when goals cannot be loaded', async ({ page }) => {
  await signUp(page)
  await completeOnboarding(page)
  await gotoReady(page, '/transactions')
  await addEntry(page, 'Expenses', 'Food', '20')
  await page.route('**/api/goals', route => route.fulfill({ status: 500 }))
  await page.getByRole('button', { name: 'Add transaction' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Add transaction' })
  await sheet.getByLabel('What for?').selectOption({ label: 'Food' })
  await sheet.getByLabel('Amount').fill('5')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.j-entry')).toHaveCount(2)
})

test.describe('confirmations', () => {
  test('signing out asks first, and only confirming signs out', async ({ page }) => {
    await signUp(page)
    await completeOnboarding(page)
    await gotoReady(page, '/settings')

    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Sign out of Jara?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/settings/)

    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await dialog.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page).toHaveURL(/\/login/)
  })
})
