# Run DaDaCat from source

[简体中文](源码运行.md) · **English** · [日本語](setup.ja.md)

[Home](../README.en.md) · [Desktop shortcut](#desktop-shortcut) · [Open at login](#open-at-login) · [Language](#language) · [macOS](#macos) · [Windows](#windows) · [Permissions and local data](#permissions-and-local-data) · [Uninstall](#quit-and-uninstall)

This source preview includes Orange Tabby, Ragdoll and Silver Shaded. All three cats work offline after setup.

## Before you start

1. [Download the source ZIP](https://github.com/shanhe-ai/DaDaCat/archive/refs/heads/main.zip) and extract it to a folder you can keep. If you already have the source, use that copy. Quit any running instance of DaDaCat.
2. Install [Node.js](https://nodejs.org/) 22.12 or newer with npm. Use macOS 13 or later, or Windows 10/11 with x64 Node.js. On Mac, check for [Command Line Tools](#macos) first.
3. Open a terminal in the project folder containing `desktop/` and `typingcat/`. Use a regular user account. Keep your system’s security protections enabled.

## Desktop shortcut

**Using an AI assistant?** Copy this request into an assistant with access to your local files and terminal. It can follow the [project instructions](../AGENTS.md) and set up the shortcut for you. Handle system dialogs and Mac permissions yourself.

```text
Get DaDaCat only from https://github.com/shanhe-ai/DaDaCat
First, read AGENTS.md and docs/setup.en.md in that repository.
Explain the install location, downloads and permissions in English.
Wait for my consent before installing from source.
Create a shortcut named 哒哒猫 on my desktop with the orange cat icon.
Verify that it points to this installation, then launch the app.
Report the shortcut check and the launch result separately.
```

**Installing it yourself?** Run these commands in order. Stop if a step fails.

```bash
cd desktop
npm run check:platform
npm ci --include=dev --ignore-scripts
npm run setup:desktop
npm start
```

The platform check runs before any downloads. Keep `--include=dev` so npm installs Electron even in production environments. Setup verifies the Electron archive against its SHA-256 checksum before extraction and creates the shortcut. On Mac it also compiles two helpers.

On a fresh install, `npm run setup:desktop` saves disk space automatically and keeps the license files. You can leave the runtime and cache in place.

- **Apple silicon and Intel Macs** keep a single extracted copy of Electron in `desktop/out/哒哒猫.app`.
- **Windows x64** keeps `desktop/node_modules/electron/dist/electron.exe`. Setup removes unused Chromium language packs only from a fresh extraction and keeps Chinese, English and Japanese.

The launcher waits up to 30 seconds for the app to report its status. If it times out or finds another instance, check the menu bar or system tray before trying again. Once the cat appears, use dummy text in another app to check whether the cat types along.

- **Reopen** by double-clicking the orange cat named **哒哒猫** on your desktop. The shortcut points to the local Mac app or the project’s Electron runtime on Windows. **Keep the project folder and its dependencies in place.**
- **Restore the shortcut** by running `npm run shortcut` in `desktop/` if this version already works. Existing shortcuts to the same project are reused. If there’s a conflict, check the old item’s target before moving it. A normal `npm start` leaves the desktop unchanged.
- **Before updating or moving the project**, turn off **Open at login**, quit the app and back up local changes. After updating the source, repeat the setup steps. Verify that 哒哒猫 launches and check any old shortcut’s target before removing it. You can now turn **Open at login** back on. A runtime update can rebuild the Mac app. Check Input Monitoring and your keycap setting after an upgrade.

## Open at login

Right-click your cat or click the cat icon in the menu bar or system tray. Select **Open at login** to start DaDaCat whenever you sign in to this account, even if your AI assistant and terminal are closed. Select it again to turn it off. This option is off by default. After a successful first install, your AI assistant will ask separately before enabling it.

From `desktop/`, run `npm run autostart -- status` to check the system setting, `npm run autostart -- on` to enable it or `npm run autostart -- off` to disable it.

If DaDaCat doesn’t start at login, check your system settings.

- **Mac** — Open **System Settings → General → Login Items & Extensions** (or **Login Items**) and check for an approval request. macOS may reject registration for an app with an ad hoc signature. If 哒哒猫 is missing, click **+** and select `desktop/out/哒哒猫.app`. Remove manually added entries here too.
- **Windows** — Check **Settings → Apps → Startup** to see if the entry is disabled.

## Language

Right-click your cat or click the cat icon in the menu bar or system tray. Choose **Language** (语言 or 言語), then **Follow system**, **简体中文**, **English** or **日本語**. Your choice takes effect immediately and is saved locally. If none of your preferred system languages are supported, the app uses English. The shortcut and Mac permission entry keep the name **哒哒猫**.

To change only DaDaCat’s terminal messages, set `DADACAT_LANG` to `en`, `ja` or `zh-CN` before running the setup commands. For example, use `export DADACAT_LANG=en` in zsh or `$env:DADACAT_LANG = 'en'` in PowerShell. This setting applies to the current shell and its child processes.

## Run without a shortcut

For development, run these commands from the project root. Stay in `desktop/` and continue with the steps for your system. `npm run setup` installs the full development runtime. Skip this section if you already used `setup:desktop`.

```bash
cd desktop
npm run check:platform
npm ci --include=dev --ignore-scripts
npm run fetch:electron
npm run setup
```

## macOS

**macOS 13 or later.** Automated checks run separately on Apple silicon and Intel. Both require you to grant Input Monitoring for the cat to react in other apps. Run `xcode-select -p` to check for Command Line Tools. If they’re missing, run `xcode-select --install` yourself and follow the onscreen instructions before continuing.

For a desktop icon, use [Desktop shortcut](#desktop-shortcut). If you chose [Run without a shortcut](#run-without-a-shortcut), compile the keyboard and window-position helpers and launch the app.

```bash
zsh native/mac-keytap/build.sh
zsh native/mac-winpos/build.sh
npm start
```

First launch creates a locally signed `desktop/out/哒哒猫.app`. You can double-click it directly. If you moved the project, rebuild it with `npm run app` in the new `desktop/` directory and check your shortcut.

If the full development runtime is absent, the rebuild automatically verifies and uses the cached Electron archive. If the archive is missing, run `npm run fetch:electron` and then rerun `npm run app` after the download succeeds.

## Windows

**Windows 10/11 x64.** Testing on a physical Windows PC is pending. Use [Desktop shortcut](#desktop-shortcut) to set up the icon. If you chose [Run without a shortcut](#run-without-a-shortcut), run the following in `desktop/` to start DaDaCat manually.

```powershell
npm start
```

If PowerShell blocks the npm script, use `npm.cmd` in place of `npm`. If the native `uiohook-napi` component is missing, check the architecture and completed installation steps. Other apps running as administrator may not trigger the cat. Keep DaDaCat at normal user privileges.

## Permissions and local data

- **Mac Input Monitoring.** To let the cat follow typing in other apps, enable **哒哒猫** yourself under **System Settings → Privacy & Security → Input Monitoring**. The cat menu has an Input Monitoring guide. If you skip this, you can still drag and pet the cat and use the wand.
- **Show keystrokes on screen** is off by default for new users. These keycaps can reveal input to people watching your screen. Turn them off before recording, sharing your screen or entering passwords and codes. Some sensitive fields may still send key events.
- **Type along in other apps** controls global keyboard input. Turn it off or quit the app to stop listening. Hiding keycaps alone keeps the typing animation active.
- **Local storage** includes your language, cat, position, size, options and cached head positions from the animation. The app does not log or upload keystrokes. Setup needs internet access to download dependencies and Electron.
- **External links** open in your default browser only when you select them in the menu. **⭐ Support on GitHub ↗** leads to the project page. **About DaDaCat** contains **Shanhe Library** and **Report an issue**. DaDaCat never reports clicks, stars the project for you or checks whether you’ve starred it. The app works offline after setup.

[Keyboard events](../desktop/src/keys.js) · [Mac helper](../desktop/native/mac-keytap/mac-keytap.c) · [Settings](../desktop/src/settings.js) · [Network rules](../desktop/src/scheme.js)

## Quit and uninstall

The cat runs independently of your terminal and AI assistant. Choose **Quit** from the cat icon in the menu bar or system tray to end this session. This keeps your **Open at login** setting.

To uninstall, turn off **Open at login** and quit. Back up any local changes you want to keep. Check that the desktop shortcut points to this project, then remove the shortcut and the project folder. On Mac, revoke Input Monitoring in System Settings yourself. If you also want to remove settings, check whether another build uses the same folder first.

| System | Settings folder |
| --- | --- |
| Mac | `~/Library/Application Support/typingcat-desktop` |
| Windows | `%APPDATA%\typingcat-desktop` |

[Report an issue](https://github.com/shanhe-ai/DaDaCat/issues) · [Report a security concern privately](../SECURITY.md#english) · [Build instructions (Chinese)](构建安装包.md)
