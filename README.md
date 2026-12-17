# FieldPilot

Remember once. Fill everywhere. A Chrome extension that learns your answers on a website and fills them on its other pages. Everything stays in your browser.

## Install

1. Run `npm install`, then `npm run build`. This creates the `dist` folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `dist` folder. Keep it where it is; Chrome loads the extension from there.
4. Pin FieldPilot from the puzzle-piece menu.
5. Open the PM-AJAY portal (`pm-ajay.dosje.gov.in`). It is on there already; refresh the page if the toolbar is missing.

For any other website, open it, click the FieldPilot icon, then **Turn on for this site** and **Allow**. Each website has its own memory.

## Use

1. Answer the questions on a page as usual, then click **Remember**.
2. On another page, click **Fill**. The number on the button shows how many questions it recognises.
3. Read the report, check the page, and submit it yourself. FieldPilot never submits.

Click **Remember** again whenever a page has new questions. It adds them and keeps the rest. The gear opens Settings, where you can edit, delete, search, export and import answers.

Before clearing Chrome data or removing the extension, use **Export**: removing it deletes your answers.

## When something is not filled

| Report says | What to do |
|---|---|
| Not in memory | Answer it, then click Remember |
| Appears more than once on the page | Fill it by hand. Copies under different headings are told apart once remembered |
| Not in this dropdown's list | The saved answer is worded differently here. Edit it in Settings |
| The same question is worded differently on another page | In Settings, open **Other wordings** for that question and add the new wording |
| A dropdown or question is missed completely | Settings, **Detection settings**. It takes CSS selectors for that site |

By default Fill leaves answers that are already on the page alone. You can change that under Preferences.

## On the PM-AJAY portal

- Choose Household ID, Category, Domain and Monitorable Indicator yourself. FieldPilot never saves, fills or changes them.
- Block, Gram Panchayat and Village are filled when empty and never changed.
- Names, addresses, mobile numbers, population figures and everything in Format III-B are not saved.
- The same question under two indicators is remembered separately.
- Fill repeats your last answers. Correct what is different for each household before submitting.

These rules are in `src/shared/profiles.ts`. They come from the portal's published code and were tested on a replica, not on the live pages.

## What works

Tested end to end in Chromium: text, number, date and long text fields, dropdowns, checkboxes, radio buttons, questions in tables, dropdowns that load after another one, pages that reload when a dropdown changes, fields in same-site frames, and Hindi questions. Custom dropdowns tested: Select2, Chosen, react-select, MUI, Ant Design, and simple hand-made ones.

Not supported: custom dropdowns that take several answers, file uploads, frames from a different website, and fields marked read-only, which includes some date pickers.

Never saved: passwords, OTPs, card details, Aadhaar and bank account numbers, and anything in a login form.

## Update

Run `npm run build`, click the reload icon on FieldPilot in `chrome://extensions`, then refresh the website. Your answers are kept.

## Develop

`npm run check` runs the type-check, all tests and the build. The first time, run `npx playwright install chromium`. See `CLAUDE.md` for the design and rules.
