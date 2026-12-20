import fs from 'node:fs';
import path from 'node:path';
import { t } from './cli-i18n.mjs';

// 仅匹配已知的 Chromium 语言包。新版增加的文件先保留，核对过再加入。
const removable = new Set((
  'af am ar bg bn ca cs da de el es es-419 et fa fi fil fr gu he hi hr hu id it ' +
  'kn ko lt lv ml mr ms nb nl pl pt-BR pt-PT ro ru sk sl sr sv sw ta te th tr uk ur vi'
).split(' ').map(locale => locale + '.pak'));

// 只处理刚校验解压的 Windows 临时副本。先确认必要文件完整，再动可选资源。
export function trimWindowsLocales(dist) {
  const root = path.resolve(dist);
  const dir = path.join(root, 'locales');
  const inspect = file => fs.lstatSync(file, { throwIfNoEntry: false });
  if (!inspect(root)?.isDirectory() || !inspect(dir)?.isDirectory()) {
    throw new Error(t('outputMissing', { file: 'locales' }));
  }
  for (const name of ['en-US.pak', 'zh-CN.pak', 'ja.pak']) {
    const st = inspect(path.join(dir, name));
    if (!st?.isFile() || !st.size) throw new Error(t('outputMissing', { file: 'locales/' + name }));
  }
  let files = 0, bytes = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!removable.has(name)) continue;
    const file = path.join(dir, name);
    const st = inspect(file);
    if (!st?.isFile() || st.nlink !== 1) continue;
    fs.unlinkSync(file);
    files++;
    bytes += st.size;
  }
  return { files, bytes };
}
