// 显式下载到 Electron 缓存。setup 另行校验并解压。
import { t } from './cli-i18n.mjs';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const require = createRequire(import.meta.url);
const { values: { platform = process.platform, arch = process.arch } } = parseArgs({
  options: { platform: { type: 'string' }, arch: { type: 'string' } }
});
const version = require('../package.json').devDependencies.electron;
let checksums;
try {
  checksums = require('electron/checksums.json');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  throw new Error(t('electronMissing'));
}
const name = `electron-v${version}-${platform}-${arch}.zip`;
if (!Object.hasOwn(checksums, name) || !/^[a-f0-9]{64}$/i.test(checksums[name])) {
  throw new Error(t('checksumMissing'));
}
const { downloadArtifact } = require('@electron/get');
await downloadArtifact({ version, artifactName: 'electron', platform, arch, checksums });
console.log(t('cacheReady', { name }));
