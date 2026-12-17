// Renders the icon to the PNG sizes Chrome needs. Only run when the artwork changes.
import { chromium } from '@playwright/test';
import fs from 'node:fs';

// A form field with a saved answer, and the cursor moving on.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<rect width="32" height="32" rx="7.5" fill="#13766a"/>
<path d="M9 9.5h14M9 16h9" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>
<path d="M9 23.2l2.6 2.4 5-5.2" fill="none" stroke="#9fe3d6" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

fs.mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: `public/icons/${size}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
