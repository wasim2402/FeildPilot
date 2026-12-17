// Bundles the test pages that use real component libraries.
import { build } from 'esbuild';
import fs from 'node:fs';

const src = 'tests/fixtures';
const out = `${src}/build`;
fs.mkdirSync(out, { recursive: true });
await build({
  entryPoints: { react: `${src}/react.tsx`, jquery: `${src}/jquery.js`, portal: `${src}/portal.tsx` },
  bundle: true, outdir: out, jsx: 'automatic', minify: true, logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.png': 'dataurl' },
});
for (const name of ['react', 'jquery', 'portal']) {
  const css = fs.existsSync(`${out}/${name}.css`) ? `<link rel="stylesheet" href="${name}.css">` : '';
  fs.writeFileSync(`${out}/${name}.html`, `<!doctype html><html><head><meta charset="utf-8"><title>${name}</title>${css}</head><body><div id="app"></div><script src="${name}.js"></script></body></html>`);
}
console.log('Built test pages');
