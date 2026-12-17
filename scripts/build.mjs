// Builds the extension into dist/. With --test, builds dist-test/, which is identical except that
// its manifest is pre-authorised for localhost, because Chrome's permission prompt cannot be automated.
import react from '@vitejs/plugin-react';
import autoprefixer from 'autoprefixer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwind from 'tailwindcss';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const test = process.argv.includes('--test');
const outDir = path.join(root, test ? 'dist-test' : 'dist');

// Empty the folder rather than replace it, so Chrome keeps its "Load unpacked" reference.
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) fs.rmSync(path.join(outDir, f), { recursive: true });

const common = {
  configFile: false,
  logLevel: 'warn',
  css: { postcss: { plugins: [tailwind({ config: path.join(root, 'tailwind.config.js') }), autoprefixer()] } },
  define: { 'process.env.NODE_ENV': '"production"' },
};
const single = (entry, name, format) => build({
  ...common, root, publicDir: false, plugins: [react()],
  build: {
    outDir, emptyOutDir: false, target: 'chrome116', modulePreload: false,
    // Chrome rejects content scripts that are not plain UTF-8, so keep the output ASCII-only.
    rollupOptions: { input: path.join(root, entry), output: { format, entryFileNames: name, inlineDynamicImports: true } },
  },
  esbuild: { charset: 'ascii' },
});

await build({
  ...common, root: path.join(root, 'src/pages'), base: './', publicDir: path.join(root, 'public'), plugins: [react()],
  build: {
    outDir, emptyOutDir: false, target: 'chrome116', modulePreload: false,
    rollupOptions: { input: { settings: path.join(root, 'src/pages/settings/index.html'), popup: path.join(root, 'src/pages/popup/index.html') } },
  },
});
await single('src/content/index.tsx', 'content.js', 'iife');
await single('src/background/index.ts', 'background.js', 'es');

if (test) {
  const file = path.join(outDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.host_permissions.push('http://localhost/*');
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2));
}
console.log(`Built ${path.relative(root, outDir)}/`);
