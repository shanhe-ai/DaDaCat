// 只报告类别和行号，避免把敏感内容写到公开的 CI 日志。
const rules = [
  ['个人目录', /\/(?:Users|home)\/[^/\r\n"']+\/|[a-zA-Z]:[\\/]+Users[\\/]+[^\\/\r\n"']+[\\/]|\/(?:private\/)?var\/folders\/\w{2}\/[\w-]{12,}\//],
  ['疑似凭据或项目号', /(?:api[_-]?key|access[_-]?token|client[_-]?secret|project[_-]?id)["']?\s*[:=]\s*["'][\w+./=-]{8,}["']|project[_-]?id["']?\s*[:=]\s*["']?\d{3,}/i],
  ['疑似密钥', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:gh[pousr]_[\w]{32,}|github_pat_[\w]{30,}|AKIA[A-Z0-9]{16}|sk-(?:proj-)?[\w-]{32,})\b/],
  ['带凭据的链接', /https?:\/\/(?:[^/\s"']+:[^/\s"']+@|[^\s"']*[?&](?:x-amz-signature|access_token|x-goog-signature|x-signature)=[^&\s"']+)/i],
  ['历史用量', /\d[\d,.]*\s*个?\s*(?:积分|点券|credits?\b)|(?:累计花费|制作成本|累计消耗|积分合计|花费积分|消耗积分|historical (?:spend|cost))\s*[:：=]?\s*[\d¥￥$]/i],
];

export function checkPublicText(name, text) {
  for (const [category, pattern] of rules) {
    const at = text.search(pattern);
    if (at >= 0) {
      const line = text.slice(0, at).split('\n').length;
      throw new Error(name + ' 第 ' + line + ' 行含' + category + '，请在本机核查');
    }
  }
}
