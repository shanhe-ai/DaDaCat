# 一起改进哒哒猫

**简体中文** · [English](CONTRIBUTING.en.md) · [日本語](CONTRIBUTING.ja.md)

欢迎反馈问题、改进翻译或提交代码。先读[项目首页](README.md)了解运行方式和测试范围。

## 反馈问题

[搜索已有问题](https://github.com/shanhe-ai/DaDaCat/issues) · [报告故障](https://github.com/shanhe-ai/DaDaCat/issues/new?template=bug.yml) · [建议功能](https://github.com/shanhe-ai/DaDaCat/issues/new?template=idea.yml)

**Issue 公开可见。** 涉及安全或隐私，请按[安全指南](SECURITY.md#简体中文)私下反馈。

- 反馈故障时写明系统版本、芯片架构、项目版本或提交号、界面语言、哪只猫、复现步骤、期望和实际表现。提建议时，说说你在什么情境下希望猫怎样回应。
- 演示请用虚构文字。分享截图前遮住键帽、其他窗口、用户名和路径。不要附按键记录、密码、令牌、账户信息或完整日志。

## 改进翻译

| 界面 | 修改位置 |
| --- | --- |
| 桌面菜单、Mac 权限引导 | [简体中文](desktop/src/locales/zh-CN.json) · [English](desktop/src/locales/en.json) · [日本語](desktop/src/locales/ja.json) |
| 源码版安装、启动和桌面快捷方式提示 | [desktop/tools/cli-i18n.mjs](desktop/tools/cli-i18n.mjs) |
| 网页播放器、控件和无障碍标签 | [typingcat/i18n.js](typingcat/i18n.js) |

新增提示时请同时补齐三种语言。保留翻译键、插值变量（如 `{name}`、`{key}`）、猫咪 ID、文件名和命令。变量位置可以按语序调整。请保留隐私提示，尤其要说清什么时候会显示按键、什么时候需要输入监控。切换语言后检查菜单和按钮是否显示完整，并同步更新相关说明。

## 提交改动

1. 每次聚焦一个问题。在自己的分支修改，说明动机和可能影响。可先看[项目结构](docs/项目结构.md)。
2. 在项目根目录运行下面两项检查。需要 Node.js 22.12 或更高版本和 npm，可以离线运行，无需安装依赖、启动应用或开启输入监控。

   ```bash
   npm --prefix desktop test
   node scripts/check-release.mjs
   ```

   第一项使用模拟输入和临时目录测试隐私、翻译、动画及构建逻辑。第二项检查三只内置猫的资源文件、文档链接、版本、常见敏感文件名，以及文本中的个人路径和凭据。它不会逐帧解码，也不能代替人工核对授权和隐私。
3. 修改桌面行为后，按[发布清单](docs/发布清单.md)试用相关功能。在拉取请求中说明验证结果、平台及未验证的部分。不要用真实密码试打。
4. 提交前检查 `git status --short`、`git diff --cached --stat` 和 `git diff --cached`。只暂存准备贡献的文件。不要上传安装包、凭据、日志或本机配置。

## 素材与授权

- 新增源代码按项目的 [MIT 许可](LICENSE) 提交。保留上游版权和许可信息。请只贡献你有权分享的内容。
- 内置图像、动画、图标和打字声按 CC BY-NC 4.0 授权。分享时请署名、附上许可并说明改动，仅限非商业用途。详见[素材许可](素材许可.md)。第三方组件遵循[各自的许可](第三方许可.md)。
