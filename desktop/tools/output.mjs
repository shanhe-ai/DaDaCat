// 自定义目录只允许新建。默认构建目录可以重做，先检查上一次生成的标志文件。
import { t } from './cli-i18n.mjs';
import fs from 'node:fs';
import path from 'node:path';

export function buildDirectory(defaultDir, customDir, marker, build) {
  const custom = customDir !== undefined;
  const dest = path.resolve(custom ? customDir : defaultDir), parent = path.dirname(dest);
  const before = fs.lstatSync(dest, { throwIfNoEntry: false });
  if (before && (custom || !before.isDirectory() || !fs.lstatSync(path.join(dest, marker), { throwIfNoEntry: false })?.isFile())) {
    throw new Error(t('outputExists', { path: dest }));
  }
  fs.mkdirSync(parent, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(parent, '.typingcat-'));
  const next = path.join(tmp, path.basename(dest)), old = path.join(tmp, 'previous');
  let keep = false;
  try {
    fs.mkdirSync(next);
    build(next);
    if (!fs.lstatSync(path.join(next, marker), { throwIfNoEntry: false })?.isFile()) throw new Error(t('outputMissing', { file: marker }));
    // 验证通过再换目录。构建失败不会删掉之前可以用的版本。
    if (before) fs.renameSync(dest, old);
    try { fs.renameSync(next, dest); }
    catch (error) {
      if (before) {
        keep = true;
        try { fs.renameSync(old, dest); }
        catch { throw new Error(t('restoreFailed', { path: old }), { cause: error }); }
        keep = false;
      }
      throw error;
    }
    return dest;
  } finally { if (!keep) fs.rmSync(tmp, { recursive: true, force: true }); }
}
