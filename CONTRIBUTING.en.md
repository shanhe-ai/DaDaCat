# Contributing to DaDaCat

[简体中文](CONTRIBUTING.md) · **English** · [日本語](CONTRIBUTING.ja.md)

Bug reports, translations and code changes are welcome. Start with the [project overview](README.en.md) for setup instructions and the current testing scope.

## Report a problem or share an idea

[Search issues](https://github.com/shanhe-ai/DaDaCat/issues) · [Report a bug](https://github.com/shanhe-ai/DaDaCat/issues/new?template=bug-en.yml) · [Suggest a feature](https://github.com/shanhe-ai/DaDaCat/issues/new?template=idea-en.yml)

**Issues are public.** For security or privacy concerns, use the [private reporting procedure](SECURITY.md#english).

- For a bug, include the OS version, CPU architecture, app version or commit, interface language, affected cat, steps to reproduce, and the expected and actual results. For a feature, describe when you would use it and what you want the cat to do.
- Use fictional text in demos. Cover keycaps, other windows, usernames and paths in screenshots. Keep keystrokes, passwords, tokens, account details and full logs out of reports.

## Improve translations

| Interface | Files |
| --- | --- |
| Desktop menus and Mac permission guide | [简体中文](desktop/src/locales/zh-CN.json) · [English](desktop/src/locales/en.json) · [日本語](desktop/src/locales/ja.json) |
| Source setup, startup and desktop shortcut messages | [desktop/tools/cli-i18n.mjs](desktop/tools/cli-i18n.mjs) |
| Web player, controls and accessibility labels | [typingcat/i18n.js](typingcat/i18n.js) |

Add new strings in all three languages. Keep translation keys, placeholders such as `{name}` and `{key}`, cat IDs, filenames and commands intact. Move placeholders as needed for natural phrasing. Preserve privacy warnings, especially when keystrokes are visible and when Input Monitoring is needed. Switch languages to check that menus and buttons fit, then update the relevant guides.

## Submit a change

1. Work on one issue per branch. Explain the motivation and likely impact. See the [project structure](docs/项目结构.md) in Chinese.
2. Run these checks from the repository root with Node.js 22.12 or newer and npm. They run offline without installing dependencies, starting the app or enabling Input Monitoring.

   ```bash
   npm --prefix desktop test
   node scripts/check-release.mjs
   ```

   The tests use simulated input and temporary directories to check privacy, translations, animation and build logic. The release check inspects the cat registry, assets, documentation links, versions and common signs of private data. It does not decode every frame. Review permissions and privacy separately.
3. For desktop changes, try the affected features on the platforms available to you. Consult the [release checklist](docs/发布清单.md) in Chinese. In your pull request, list the platforms, results and remaining gaps. Never test with a real password.
4. Review `git status --short`, `git diff --cached --stat` and `git diff --cached`. Stage only the files you intend to share. Exclude installers, credentials, logs and local settings.

## Assets and permissions

- Contribute source code under the project's [MIT license](LICENSE). Keep upstream copyright and license notices. Share only material you have permission to contribute.
- Bundled images, animations, icons and typing sounds are licensed under CC BY-NC 4.0 for noncommercial use. When sharing them, credit the authors, include the license and indicate any changes. See the [asset terms](素材许可.md#english-summary). Third-party components retain [their own licenses](第三方许可.md).
