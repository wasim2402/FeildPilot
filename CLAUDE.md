# FieldPilot

Personal Chrome extension (Manifest V3). Remembers form questions and their answers on a website, then fills them on any other page of that site. Built for the Adarsh Gram pages of the PM-AJAY portal; works on any site the user turns on. Local only: no backend, accounts, AI, analytics or network calls.

## Product requirements

- **Remember** reads every answered question on the page and merges it into one collection per website origin. It adds and updates, never deletes.
- **Fill** matches by question text, never position, and fills everything it is confident about. It reports what it filled and what it skipped, and why.
- **Settings** lists, searches, edits and deletes answers, and exports, imports or clears them.
- The toolbar shows Remember and Settings, plus Fill once the site has memory.
- Priority when trading off: Remember, cross-page storage, matching, Fill, editing, then common input types.

## Rules that must not be broken

1. Never submit a form. `fillPage` blocks `submit` events while it runs.
2. When unsure, skip and say why. A wrong answer is worse than an empty field. No fuzzy or similarity matching: "male members" and "female members" are nearly the same string.
3. Never store passwords, OTPs, payment details, Aadhaar or bank account numbers, login forms or hidden fields (`shared/sensitive.ts`), or answers that identify one household or person on a known portal (`shared/profiles.ts`).
4. An untouched page default must not replace a saved answer (`isPageDefault`).
5. Verify after filling. Report success only if the page kept the value.
6. Run only on the PM-AJAY portal (`host_permissions`) and sites the user turned on. Chrome's granted host permissions are the only list of enabled sites; do not keep another.
7. All storage writes go through the service worker, which runs them one at a time. The site key comes from `sender`, not from the message.
8. Do not claim support for a dropdown library without an end-to-end test that uses the real library.
9. Do not invent the Adarsh Gram portal's markup. See "The target portal".

## Layout

| Path | Purpose |
|---|---|
| `src/shared/` | Types, text normalisation, matching, memory (schema, migrations, merge), messages. Pure logic except `messages.ts` and `useStore.ts` |
| `src/content/detect.ts` | Finds the questions on a page |
| `src/content/labels.ts` | Works out a control's question: explicit label, table row and column, nearby text, placeholder, then name |
| `src/content/values.ts`, `remember.ts` | Read current values |
| `src/content/fill.ts`, `dropdown.ts`, `setters.ts` | Fill, custom dropdowns, framework-safe events |
| `src/content/resume.ts` | Continues Fill after a dropdown reloads the page |
| `src/background/` | Site activation and storage writes |
| `src/pages/` | Settings and popup |
| `tests/fixtures/` | Test pages, including ones using real component libraries |

## Commands

- `npm run build`: production build into `dist/`
- `npm test`: unit tests
- `npm run test:e2e`: builds `dist-test/` and runs the real extension in Chromium
- `npm run check`: type-check, all tests, then build. Run before calling anything done
- `npm run package`: zip in `release/`

`dist-test/` differs from `dist/` only in being pre-authorised for localhost, because Chrome's permission prompt cannot be automated.

## Gotchas

- The toolbar lives in a shadow root inside pages that may change the root font size, so Tailwind is v3 with a px scale. Do not use rem. Tailwind v4 relies on `@property`, which does not work in shadow roots.
- Elements may come from same-origin iframes. Compare tag names; never use `instanceof`.
- Sites put `autocomplete="new-password"` on ordinary fields, so it does not mean "password".
- Changing the stored shape requires a new `SCHEMA_VERSION` and a step in `MIGRATIONS` (`shared/memory.ts`).

## The target portal

`https://pm-ajay.dosje.gov.in` (village users work under `/adarsh-gram-village/…`). A React single-page app. Its front-end bundle is public; the data-entry pages need a login and show 404 without one. `src/shared/profiles.ts` and `tests/fixtures/portal.tsx` are based on the bundle read on 17 December 2026. The logged-in pages have not been seen, so the first report from real use outranks the replica.

- Format III(A) is filled once per household. Household ID, Category, Domain and Monitorable Indicator decide which record is open, so filling them could put answers on the wrong household. Never save, fill or change them.
- Questions sit in tables headed "S.No. / Particulars / Status / No. / Name", under a line such as "1.2 – indicator". Wording repeats between indicators, so that line is part of the question's identity (`strictSection`).
- Dropdowns are `button[aria-haspopup=listbox]` with `role=option` buttons in a portal. Yes/No answers are native selects.
- Read-only inputs are prefilled or calculated by the portal. Do not save them.
- Never call the portal's API or automate its login.
