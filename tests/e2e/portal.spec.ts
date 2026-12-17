import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The portal's address is answered from tests/fixtures. Nothing reaches the real website.
const PORTAL = 'https://pm-ajay.dosje.gov.in';
let context: BrowserContext;
let profile: string;

test.beforeEach(async () => {
  const dir = path.resolve('dist-test');
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldpilot-'));
  context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, viewport: { width: 1200, height: 1000 }, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
  await context.route(`${PORTAL}/**`, (route) => {
    const js = route.request().url().endsWith('/portal.js');
    return route.fulfill({ contentType: js ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', body: fs.readFileSync(`tests/fixtures/build/portal.${js ? 'js' : 'html'}`, 'utf8').replace('src="portal.js"', 'src="/portal.js"') });
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await expect.poll(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(1);
});
test.afterEach(async () => { await context.close(); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); });

const button = (p: Page, name: RegExp | string) => p.locator('#fieldpilot-root').getByRole('button', { name });
const report = (p: Page) => p.getByTestId('report');
const state = (p: Page) => p.evaluate(() => (window as any).state);
async function open(page = '/adarsh-gram-village/format-3a/add') {
  const p = await context.newPage();
  await p.goto(PORTAL + page);
  await expect(button(p, 'Remember')).toBeVisible(); // works without turning the site on
  return p;
}
async function choose(p: Page, label: string, option: string) {
  await p.locator('div:has(> label)').filter({ hasText: new RegExp(`^${label}`) }).locator('button').click();
  await p.getByRole('option', { name: option }).first().click();
}
async function answerFirstHousehold(): Promise<Page> {
  const p = await open();
  await choose(p, 'Block', 'South');
  await choose(p, 'Gram Panchayat', 'Sitapur GP');
  await choose(p, 'Village', 'Village 7');
  await choose(p, 'Category', 'SC');
  await choose(p, 'Household ID', 'HH-1');
  await choose(p, 'Domain', 'Health');
  await p.fill('#mobile', '9876543210');
  await p.locator('[data-q=a] select').selectOption('Yes');
  await p.locator('[data-q=b] select').selectOption('No');
  await p.locator('[data-q=c] input').fill('4');
  await p.locator('[data-q=e] select').selectOption('Yes');
  await p.locator('[data-q=f] input').fill('2');
  await p.locator('[data-q=g] input').first().fill('Somebody Private');
  await button(p, 'Remember').click();
  await expect(report(p)).toContainText('Remembered 8 fields successfully');
  return p;
}
const saved = async () => {
  const s = await context.serviceWorkers()[0].evaluate(() => chrome.storage.local.get('fieldpilot')) as any;
  return s.fieldpilot.sites[PORTAL].fields as any[];
};

test('saves the survey answers and location, but nothing about the household itself', async () => {
  await answerFirstHousehold();
  const all = await saved();
  expect(all.map((f) => [f.scoped ? f.section : '', f.question, f.displayValue])).toEqual([
    ['', 'Block', 'South'], ['', 'Gram Panchayat', 'Sitapur GP'], ['', 'Village', 'Village 7'],
    ['1.1 – Households with a toilet', 'Does the household have a toilet?', 'Yes'],
    ['1.1 – Households with a toilet', 'Is the toilet in use?', 'No'],
    ['1.1 – Households with a toilet', 'Number of eligible persons', '4'],
    ['1.2 – Households with tap water', 'Does the household have a tap connection?', 'Yes'],
    ['1.2 – Households with tap water', 'Number of eligible persons', '2'],
  ]);
  expect(JSON.stringify(all)).not.toMatch(/HH-1|Person One|9876543210|Somebody Private|Dark Mode|Auto|Health"/);
});

test('fills the next household without changing which household or domain is open', async () => {
  const p = await answerFirstHousehold();
  await choose(p, 'Household ID', 'HH-2'); // the portal clears the answers
  await choose(p, 'Domain', 'Education');
  await button(p, /^Fill/).click();
  await expect(report(p)).toContainText('Filled 5 fields', { timeout: 20_000 });
  const s = await state(p);
  expect(s).toMatchObject({ household: '2', domain: '2', category: '1', village: '7' });
  expect(s.answers).toEqual({ a: 'Yes', b: 'No', c: '4', e: 'Yes', f: '2' }); // b only appears once a is Yes
  expect(await p.evaluate(() => (window as any).submitted)).toBeUndefined();
});

test('fills Block, Gram Panchayat and Village in turn on an empty page, and leaves the household to the user', async () => {
  await answerFirstHousehold();
  const p = await open();
  await button(p, /^Fill/).click();
  await expect(report(p)).toContainText('Filled 3 fields', { timeout: 30_000 });
  expect(await state(p)).toMatchObject({ block: '2', gp: '2', village: '7', category: '', household: '', domain: '', answers: {} });
});

test('never changes a different village that is already chosen, even when set to replace answers', async () => {
  await answerFirstHousehold();
  await context.serviceWorkers()[0].evaluate(async () => {
    const s = await chrome.storage.local.get('fieldpilot') as any;
    s.fieldpilot.prefs.overwrite = true;
    await chrome.storage.local.set(s);
  });
  const p = await open();
  await choose(p, 'Block', 'North');
  await choose(p, 'Gram Panchayat', 'Rampur GP');
  await choose(p, 'Village', 'Village 3');
  await button(p, /^Fill/).click();
  await expect(report(p)).toContainText('Kept the existing value', { timeout: 20_000 });
  expect(await state(p)).toMatchObject({ block: '1', gp: '1', village: '3' });
});

test('saves nothing from pages that list individual beneficiaries', async () => {
  const p = await open('/adarsh-gram-village/format-3b/add');
  await choose(p, 'Block', 'South');
  await button(p, 'Remember').click();
  await expect(report(p)).toContainText('Nothing saved from this page');
});
