import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_ROOT = 'http://localhost:4179';

const test = base.extend<{ context: BrowserContext; extensionId: string }>({
  context: async ({}, use) => {
    const dir = path.resolve('dist-test');
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldpilot-'));
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium', headless: true, viewport: { width: 1200, height: 900 },
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    // The service worker registers the content script right after install.
    await expect.poll(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(1);
    await use(context);
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  },
  extensionId: async ({ context }, use) => { await use(new URL(context.serviceWorkers()[0].url()).host); },
});

const button = (p: Page, name: RegExp | string) => p.locator('#fieldpilot-root').getByRole('button', { name });
const report = (p: Page) => p.getByTestId('report');
const stored = async (c: BrowserContext, origin = URL_ROOT) => {
  const s = await c.serviceWorkers()[0].evaluate(() => chrome.storage.local.get('fieldpilot')) as any;
  return (s.fieldpilot?.sites[origin]?.fields ?? []) as any[];
};
const answer = async (c: BrowserContext, q: string) => (await stored(c)).find((f) => f.question === q)?.displayValue;

async function open(c: BrowserContext, url: string): Promise<Page> {
  const page = await c.newPage();
  await page.goto(`${URL_ROOT}/${url}`);
  await expect(button(page, 'Remember')).toBeVisible();
  return page;
}

async function answerPageA(p: Page) {
  await p.fill('#vn', 'Rampur');
  await p.selectOption('#state', '9');
  await p.selectOption('#district', '102');
  await p.fill('#pop', '1250');
  await p.fill('#male', '640');
  await p.fill('#sd', '2026-03-14');
  await p.fill('#rem', 'Near canal');
  await p.fill('#pc', '226001');
  await p.fill('#hi', '310');
  await p.getByLabel('Yes').check();
  await p.getByLabel('School').check();
  await p.getByLabel('Bank').check();
  await p.check('#decl');
  await p.fill('#tap', '88');
  await p.fill('#tapr', 'From survey');
  await p.selectOption('#wq', 'Yes');
  await p.fill('#aad', '123412341234');
  await p.fill('#otp', '5555');
  await p.fill('#u', 'officer1');
  await p.fill('#p', 'secret');
}

async function replaceExisting(c: BrowserContext, extensionId: string) {
  const s = await c.newPage();
  await s.goto(`chrome-extension://${extensionId}/settings/index.html`);
  await s.getByLabel('When a field already has an answer').selectOption('replace');
  await s.close();
}

async function rememberPageA(c: BrowserContext): Promise<Page> {
  const p = await open(c, 'page-a.html');
  await answerPageA(p);
  await button(p, 'Remember').click();
  await expect(report(p)).toContainText(/Remembered \d+ fields successfully/);
  return p;
}

test('Remember captures questions and values, and never private fields', async ({ context }) => {
  const p = await open(context, 'page-a.html');
  await expect(button(p, /^Fill/)).toHaveCount(0); // nothing remembered yet
  await answerPageA(p);
  await button(p, 'Remember').click();
  await expect(report(p)).toContainText('Remembered 17 fields successfully');
  await expect(button(p, /^Fill/)).toBeVisible();

  const all = await stored(context);
  expect(Object.fromEntries(all.map((f) => [f.question, f.displayValue]))).toEqual({
    '1. Village Name': 'Rampur', State: 'Uttar Pradesh', District: 'Lucknow', 'Total population (2011)': '1250',
    'Number of male members': '640', 'Survey date': '2026-03-14', Remarks: 'Near canal', 'PIN Code': '226001', 'गाँव में कुल परिवार': '310',
    'Is the village connected by an all-weather road?': 'Yes',
    'Facilities available — School': 'Checked', 'Facilities available — Health centre': 'Unchecked', 'Facilities available — Bank': 'Checked',
    'Gram Sabha meeting held': 'Checked', 'Households with tap connection': '88', 'Households with tap connection — Remarks': 'From survey',
    'Is water quality tested?': 'Yes',
  } as Record<string, string>);
  expect(JSON.stringify(all)).not.toMatch(/123412341234|5555|officer1|secret/);
});

test('answers from page A fill page B: reordered, dependent, dynamic and ambiguous fields', async ({ context, extensionId }) => {
  await rememberPageA(context);
  await replaceExisting(context, extensionId);
  const p = await open(context, 'page-b.html');
  await expect(p.getByTestId('match-count')).toBeVisible();
  await button(p, /^Fill/).click();
  await expect(report(p)).toContainText('Filled', { timeout: 20_000 });

  await expect(p.locator('#vn')).toHaveValue('Rampur'); // "Name of the Village" = "Village Name"
  await expect(p.locator('#pop')).toHaveValue('1250'); // replaced the existing 1
  await expect(p.locator('#rem')).toHaveValue('Near canal');
  await expect(p.locator('#hi')).toHaveValue('310');
  await expect(p.locator('#sd')).toHaveValue('2026-03-14');
  await expect(p.locator('#r0')).toBeChecked();
  await expect(p.locator('input[name=wq][value="12"]')).toBeChecked(); // dropdown answer into radios
  await expect(p.locator('#state')).toHaveValue('U'); // same label, different id
  await expect(p.locator('#district')).toHaveValue('7'); // loaded after State
  await expect(p.locator('#tap')).toHaveValue('88'); // appeared after District
  await expect(p.getByLabel('Bank', { exact: true })).toBeChecked();
  await expect(p.getByLabel('School')).toBeChecked();
  await expect(p.getByLabel('Health centre')).not.toBeChecked();

  await expect(p.locator('#female')).toHaveValue(''); // similar wording, different question
  await expect(p.locator('#nw')).toHaveValue('');
  await expect(p.locator('#pc1')).toHaveValue(''); // repeated question
  await expect(p.locator('#pc2')).toHaveValue('');
  await expect(report(p)).toContainText('appears more than once');
  expect(await p.evaluate(() => (window as any).submitted)).toBeUndefined();
});

test('Remember merges new questions, updates changed ones and protects answers from page defaults', async ({ context }) => {
  await rememberPageA(context);
  const before = (await stored(context)).length;
  const p = await open(context, 'page-b.html'); // population shows its default, 1
  await p.fill('#nw', '4.5');
  await p.fill('#sd', '2026-04-01');
  await button(p, 'Remember').click();
  await expect(report(p)).toContainText('Remembered');
  expect((await stored(context)).length).toBe(before + 1);
  expect(await answer(context, 'Distance to nearest bank (km)')).toBe('4.5');
  expect(await answer(context, 'Survey date')).toBe('2026-04-01');
  expect(await answer(context, 'Total population (2011)')).toBe('1250');
  expect(await answer(context, '1. Village Name')).toBe('Rampur');
});

test('repeated questions are kept apart by their section heading', async ({ context }) => {
  const p = await open(context, 'page-b.html');
  await p.fill('#pc1', '111111');
  await p.fill('#pc2', '222222');
  await button(p, 'Remember').click();
  await expect(report(p)).toContainText('Remembered');
  await p.reload();
  await button(p, /^Fill/).click();
  await expect(p.locator('#pc1')).toHaveValue('111111');
  await expect(p.locator('#pc2')).toHaveValue('222222');
});

test('controlled React inputs, react-select, MUI, Ant Design and a hand-made dropdown', async ({ context }) => {
  const a = await open(context, 'build/react.html?v=a');
  await button(a, 'Remember').click();
  await expect(report(a)).toContainText('Remembered');
  const saved = Object.fromEntries((await stored(context)).map((f) => [f.question, f.displayValue]));
  expect(saved).toEqual({
    'Head of family name': 'Ram Kumar', 'Age of head': '42', Gender: 'Male', 'Main crop': 'Rice', Block: 'South', 'Soil type': 'Clay',
    'Irrigation source': 'Canal', Ward: 'Village 2', Habitation: 'Village 250', 'House type': 'Pucca', 'Family consents to survey': 'Checked',
  });

  const b = await open(context, 'build/react.html?v=b');
  await button(b, /^Fill/).click();
  await expect(report(b)).toContainText('Filled 11 fields', { timeout: 30_000 });
  // React's own state, not just what the DOM shows.
  expect(await b.evaluate(() => (window as any).state)).toEqual({
    name: 'Ram Kumar', age: '42', gender: 'm', ok: true, crop: 'Rice', remote: 'South', soil: 'Clay', source: 'Canal', ant: 'v2', long: 'v250',
  });
  await expect(b.locator('#plain')).toHaveText('Pucca');
  expect(await b.evaluate(() => (window as any).submitted)).toBeUndefined();
});

test('Select2 and Chosen', async ({ context }) => {
  const a = await open(context, 'build/jquery.html?v=a');
  await button(a, 'Remember').click();
  await expect(report(a)).toContainText('Remembered 2 fields');
  const b = await open(context, 'build/jquery.html?v=b');
  await button(b, /^Fill/).click();
  await expect(report(b)).toContainText('Filled 2 fields');
  await expect(b.locator('#sch')).toHaveValue('41');
  await expect(b.locator('#dep')).toHaveValue('72');
  await expect(b.locator('.select2-selection__rendered')).toContainText('MGNREGA');
  await expect(b.locator('.chosen-single')).toContainText('Roads');
  expect(await b.evaluate(() => (window as any).changes.sort())).toEqual(['dep', 'sch']);
});

test('forms inside same-origin iframes', async ({ context }) => {
  await rememberPageA(context);
  const p = await open(context, 'iframe.html');
  await expect(p.getByTestId('match-count')).toBeVisible();
  await button(p, /^Fill/).click();
  await expect(p.frameLocator('iframe').locator('#district')).toHaveValue('7', { timeout: 20_000 });
  await expect(p.locator('#fieldpilot-root')).toHaveCount(1);
});

test('settings: edit, search, aliases, delete, export, clear and import', async ({ context, extensionId }) => {
  const a = await rememberPageA(context);
  const [s] = await Promise.all([context.waitForEvent('page'), button(a, 'Settings').click()]);
  await expect(s.getByRole('heading', { name: 'Saved answers' })).toBeVisible();
  expect(s.url()).toContain(extensionId);

  await s.getByLabel('Answer for Total population (2011)').fill('9999');
  await s.getByLabel('Answer for State').selectOption({ label: 'Bihar' });
  const male = s.getByTestId('row').filter({ hasText: 'Number of male members' });
  await male.getByText('Other wordings').click();
  await male.getByLabel('Other wordings for Number of male members').fill('Number of female members');
  await s.getByRole('button', { name: 'Save changes' }).click();
  await expect(s.getByText('Saved 3 changes')).toBeVisible();

  await s.getByLabel('Search questions and answers').fill('near canal');
  await expect(s.getByTestId('row')).toHaveCount(1);
  await s.getByRole('button', { name: 'Delete Remarks' }).click();
  await s.getByRole('button', { name: 'Delete question' }).click();
  await expect(s.getByText('Question deleted')).toBeVisible();

  await replaceExisting(context, extensionId);
  const b = await open(context, 'page-b.html');
  await button(b, /^Fill/).click();
  await expect(b.locator('#pop')).toHaveValue('9999');
  await expect(b.locator('#state')).toHaveValue('B');
  await expect(b.locator('#female')).toHaveValue('640'); // via the alias
  await expect(b.locator('#rem')).toHaveValue('');
  await expect(report(b)).toContainText('is not in this dropdown', { timeout: 20_000 }); // Lucknow is not in Bihar

  await s.bringToFront();
  const [download] = await Promise.all([s.waitForEvent('download'), s.getByRole('button', { name: 'Export' }).click()]);
  const file = await download.path();
  const count = (await stored(context)).length;
  await s.getByRole('button', { name: 'Clear all memory' }).click();
  await s.getByRole('button', { name: /^Delete all/ }).click();
  await expect(s.getByText('No answers saved yet')).toBeVisible();
  expect((await stored(context)).length).toBe(0);
  await s.getByTestId('import-file').setInputFiles(file);
  await expect(s.getByText(`Imported ${count} questions`)).toBeVisible();
  expect((await stored(context)).length).toBe(count);
});

test('answers already on the page are kept by default', async ({ context }) => {
  await rememberPageA(context);
  const p = await open(context, 'page-b.html');
  await button(p, /^Fill/).click();
  await expect(report(p)).toContainText('Kept the existing value', { timeout: 20_000 });
  await expect(p.locator('#pop')).toHaveValue('1');
  await expect(p.locator('#vn')).toHaveValue('Rampur');
});

test('continues after a dropdown reloads the page, and respects the page’s own limits', async ({ context }) => {
  await rememberPageA(context);
  const p = await open(context, 'page-c.html');
  await button(p, /^Fill/).click();
  await expect(p.locator('#district')).toHaveValue('2', { timeout: 20_000 });
  await expect(report(p)).toContainText('longer than the 3 characters', { timeout: 20_000 });
  await expect(p.locator('#state')).toHaveValue('9');
  expect(await p.evaluate(() => sessionStorage.loads)).toBe('3'); // first load + State + District, then it stops
  await expect(report(p)).toContainText('The page does not allow this value');
  await expect(report(p)).toContainText('read-only');
  for (const id of ['#vn', '#pop', '#pc']) await expect(p.locator(id)).toHaveValue('');
  // A reload the user makes must not fill anything.
  await p.goto(`${URL_ROOT}/page-c.html`);
  await p.waitForTimeout(1200);
  await expect(p.locator('#state')).toHaveValue('');
});

test('detection settings teach it an unrecognisable dropdown', async ({ context }) => {
  const a = await rememberPageA(context);
  const [s] = await Promise.all([context.waitForEvent('page'), button(a, 'Settings').click()]);
  await s.getByText('Detection settings for').click();
  await s.getByLabel('Custom dropdowns').fill('[data-dd]');
  await s.getByLabel('Dropdown options').fill('.pop i');
  await s.getByLabel('Question text').fill('[data-q]');
  await s.getByLabel('Ignore').fill('#f');
  await s.getByRole('button', { name: 'Save detection settings' }).click();
  await expect(s.getByText('Detection settings saved')).toBeVisible();
  const p = await open(context, 'page-c.html');
  await button(p, /^Fill/).click();
  await expect(p.locator('[data-dd]')).toHaveText('Yes');
  await expect(report(p)).toContainText('Filled 1 field');
  await expect(p.locator('#state')).toHaveValue(''); // ignored
});

test('does nothing on sites that were not turned on', async ({ context }) => {
  const p = await context.newPage();
  await p.goto('http://127.0.0.1:4179/page-a.html');
  await p.waitForTimeout(800);
  await expect(p.locator('#fieldpilot-root')).toHaveCount(0);
});

test('toolbar can be dragged and remembers its place', async ({ context }) => {
  const p = await open(context, 'page-a.html');
  const bar = p.getByRole('toolbar', { name: 'FieldPilot' });
  const from = (await bar.boundingBox())!;
  await p.mouse.move(from.x + 14, from.y + 20);
  await p.mouse.down();
  await p.mouse.move(from.x - 386, from.y - 480, { steps: 8 });
  await p.mouse.up();
  const to = (await bar.boundingBox())!;
  expect(Math.round(to.x - from.x)).toBe(-400);
  expect(Math.round(to.y - from.y)).toBe(-500);
  await p.reload();
  await expect.poll(async () => Math.round((await bar.boundingBox())?.x ?? 0)).toBe(Math.round(to.x));
});
