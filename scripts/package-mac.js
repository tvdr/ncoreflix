import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') throw new Error('A macOS-csomagolást macOS-en futtasd.');

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist');
const [folder] = await packager({
  dir: root,
  name: 'ncoreflix',
  platform: 'darwin',
  arch: process.arch,
  appBundleId: 'local.ncoreflix.desktop',
  out,
  icon: join(root, 'desktop', 'icon.icns'),
  asar: true,
  overwrite: true,
  ignore: [
    /^\/(?:data|dist|test|scripts|\.idea|\.git|\.agents|\.codex|\.aws)(?:\/|$)/,
    /^\/\.env(?:\.|$)/,
    /^\/\.DS_Store$/,
  ],
});

const archive = join(out, `ncoreflix-macOS-${process.arch}.zip`);
const bundle = join(folder, 'ncoreflix.app');
execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle]);
execFileSync('codesign', ['--verify', '--deep', '--strict', bundle]);
rmSync(archive, { force: true });
execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive]);
console.log(archive);
