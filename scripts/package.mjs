// Makes two zips in release/:
//   FieldPilot-<version>-share.zip  for giving to a person: the extension folder plus an install guide
//   fieldpilot-<version>.zip        for the Chrome Web Store: manifest.json at the root
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const { version } = JSON.parse(fs.readFileSync('dist/manifest.json', 'utf8'));
fs.mkdirSync('release', { recursive: true });

function zip(out, dir) {
  fs.rmSync(out, { force: true });
  // Windows ships bsdtar, which writes zips. Git Bash's own tar does not.
  if (process.platform === 'win32') execFileSync(`${process.env.SystemRoot}\\System32\\tar.exe`, ['-a', '-cf', out, '-C', dir, ...fs.readdirSync(dir)]);
  else execFileSync('zip', ['-qr', fs.realpathSync('release') + out.slice('release'.length), '.'], { cwd: dir });
  console.log(`Packaged ${out}`);
}

zip(`release/fieldpilot-${version}.zip`, 'dist');

const stage = 'release/stage';
fs.rmSync(stage, { recursive: true, force: true });
fs.cpSync('dist', `${stage}/FieldPilot`, { recursive: true });
fs.copyFileSync('docs/How to install.html', `${stage}/How to install.html`);
zip(`release/FieldPilot-${version}-share.zip`, stage);
fs.rmSync(stage, { recursive: true });
