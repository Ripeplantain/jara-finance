# Product

## Platform

web

## Users

Anyone in Ghana managing money across cash, Mobile Money and a bank account at
once. The user explicitly declined to optimise for a single segment — salaried
Accra professional, informal/irregular earner, and student all count — and asked
that the design serve **the moment of financial pressure all three share**: a
decision is pending, the money is finite, and the real figures are scattered
across three places that do not talk to each other.

Conditions are phone-first but desktop is genuinely used: a few glances a week on
a phone, mid-decision, plus an occasional longer sit-down at a desk. Neither
viewport is an afterthought.

## Product Purpose

Jara answers one question every month: what is left? The user plans income, bills,
expenses, savings and debt, logs money as it moves, and reads planned against
actual. Success is a user trusting that figure enough to act on it without
opening a spreadsheet.

## Positioning

**A budget spreadsheet's simplicity, without its mistakes.** Planning a month is
listing names and amounts. What a spreadsheet gets wrong, Jara enforces: every
figure on screen belongs to the month on screen, two items with the same name
never count twice, and correcting an old transaction corrects everything after it.

The product's claim is **arithmetic the user can audit**.

## Operating Context

- Money lives in cash, Mobile Money and a bank account. Jara deliberately does not
  track where it sits, only what was planned and what happened.
- Currency is GHS, displayed as GH₵. Default timezone `Africa/Accra`, set per
  user at onboarding, and it decides what "this month" means for every figure.
- Everything is monthly.

## Capabilities and Constraints

**Ships today:** email/password auth, onboarding (name, timezone), a monthly plan in
five groups with copy-from-last-month and optional carry-over, transactions,
planned against actual, a breakdown of where money went, and savings goals.

**Hard technical constraints, enforced in code and tests:**

1. Money is integer pesewas, never a float.
2. Totals are derived from entries and never stored.
3. Every user-data query filters `userId` in its SQL `where` clause.
4. Schema changes go through generated Drizzle migrations.

Design work lives in `app/` and may not compute a financial figure in a
component, nor render money except through the `MoneyAmount` contract.

## Brand Commitments

- Name: the app is **Jara Finance**, shortened to **Jara** everywhere in the
  interface.
- Voice: plain and specific. States the figure and where it came from. Says "it
  does not have that number" rather than guessing.
- **Never judgmental or preachy.** Red alarms, scolding copy and guilt as a
  motivator are out. Spending is shown in ink with a minus sign, income in teal;
  direction is always sign and label, never colour alone. The app reports; it does not lecture.
- **Never the crypto/hype aesthetic.** Neon on near-black, glow edges and
  breathless motion read as a scam to this audience.
- Binding visual constraints the user set directly: the brand mark is a
  **geometric open-loop J**, and the app
  carries a **real, self-hosted typeface** (via `@nuxt/fonts`) rather than the
  browser default stack. The visual system is **Modern Financial Minimalism**:
  warm paper, ink text, deep teal action, sparing champagne, serif figures
  (Fraunces) with an Instrument Sans interface; the mark stays in teal beside a
  Fraunces "Jara" wordmark. `DESIGN.md` is the source.
- Money direction is meaning, not decoration — a long-standing commitment in this
  codebase, not a style preference.

## Evidence on Hand

- `README.md` is current and is the closest thing to a spec.
- Jara's open-loop J appears in the shell, auth layout, SVG favicon, PNG app
  icons and ICO.
- Fraunces and Instrument Sans are configured through `@nuxt/fonts` and self-hosted at build time.
- **Absences that must not be fabricated:** there are no users, no customers, no
  testimonials, no press, no pricing, no benchmarks, no funding, no partnerships,
  no bank or telco integrations, and no launch date. Six code comments cite a PRD
  by section but no PRD file exists in the repo. Any figure shown in design work
  is demonstration data and must be labelled as such.

## Product Principles

1. **Show the arithmetic.** Every figure can be traced to the rows that produced
   it. The user's trust is the product; an unexplained number spends it.
2. **Answer the decision, not the category.** The useful output is "yes, and this
   is what is left" — not a dashboard the user has to interpret.
3. **Conservative by default.** Where a figure could be read two ways, show the
   one that will not break a plan the user already made.
4. **Report, never lecture.** Name the fact and what it implies. The user decides
   what it means about them.
5. **Few things, done plainly.** A new feature has to earn its place on three screens.

## Accessibility & Inclusion

- Money direction is never conveyed by colour alone.
- Every control is labelled; progress and chart elements keep their `aria-*`.
- Light and dark must both work — tokens are defined twice.
- Mobile-first at phone width, and usable at desktop width without a separate
  design.
