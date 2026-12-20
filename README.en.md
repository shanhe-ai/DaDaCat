<h1 align="center">DaDaCat · 哒哒猫</h1>
<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a></p>
<p align="center"><strong>You type. Your cat goes tap, tap, tap.</strong><br>A desktop companion that taps a tiny keyboard and follows your mouse.</p>
<p align="center"><img src="docs/图/status.svg" alt="Source preview · Code MIT · AI assets CC BY-NC 4.0"></p>
<p align="center">
  <a href="#get-started"><strong>Get started</strong></a> ·
  <a href="#play-with-your-cat">Demos</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/图/三只猫.png">
    <img src="docs/图/三只猫.gif" width="720" alt="An orange tabby typing, a ragdoll yawning and a silver shaded cat turning to follow the pointer with a paw on the mouse">
  </picture>
  <br><sub>Meet Orange Tabby, Ragdoll and Silver Shaded, from left to right. These clips show the desktop app’s AI-generated cat animations.</sub>
</p>

## Play with your cat

Each key makes your cat reach with its left or right paw. [Type faster](docs/图/橘猫打字.gif) and both paws get busy. Move the pointer to see the cat turn its head and put a paw on its mouse.

| Take a break | Change shifts |
| :---: | :---: |
| <img src="docs/图/撸猫.gif" width="352" alt="A ragdoll rolls over for a belly rub"> | <img src="docs/图/换猫.gif" width="352" alt="A ragdoll takes over the keyboard from the orange tabby"> |
| Right-click and choose **Pet the cat** for a belly rub | Pick another cat from the menu to see them swap places |

Try the **Wand toy**, drag your cat to a new spot, or turn on **Click through the cat** to reach the window underneath. Lost your cat? Click the cat icon in the menu bar or system tray and choose **Move → Reset to bottom right**.

## Get started

**Source preview.** This version has no official installer yet. Setup downloads dependencies. All three cats then work offline. No sign-in is required.

[Download source ZIP](https://github.com/shanhe-ai/DaDaCat/archive/refs/heads/main.zip) · [Repository](https://github.com/shanhe-ai/DaDaCat) · [Report an issue](https://github.com/shanhe-ai/DaDaCat/issues)

**Using an AI assistant?** Copy this request into an assistant that can access your local files and terminal.

```text
Get DaDaCat only from https://github.com/shanhe-ai/DaDaCat
First, read AGENTS.md and docs/setup.en.md in that repository.
Explain the install location, downloads and permissions in English.
Wait for my consent before installing from source.
Create a shortcut named 哒哒猫 on my desktop with the orange cat icon.
Verify that it points to this installation, then launch the app.
Report the shortcut check and the launch result separately.
```

**Manual setup.** Extract the source ZIP to a permanent folder. The ZIP skips Git history to save disk space. If you already have the full source, use that copy. You’ll need Node.js 22.12 or newer and npm. Follow the [setup guide](docs/setup.en.md) for your platform.

| Platform | Setup | Testing |
| --- | --- | --- |
| macOS 13 or later | [Mac](docs/setup.en.md#macos) | Separate automated checks on Apple silicon and Intel. You grant Input Monitoring yourself. |
| Windows 10 or 11 (x64) | [Windows](docs/setup.en.md#windows) | Automated checks on x64. Extra permissions are usually unnecessary. Live typing on a physical PC is unverified. |

**Language.** The app follows your system language by default. Right-click your cat or click the cat icon in the menu bar or system tray. Open **Language** (语言 or 言語) and choose **简体中文**, **English** or **日本語**. The change takes effect immediately and is saved for next time. The desktop shortcut keeps its name, **哒哒猫**.

Double-click the orange cat to reopen the app. Keep the project folder in its original location. On Mac, you’ll need to grant Input Monitoring yourself for the cat to follow typing in other apps. [Restore a missing shortcut](docs/setup.en.md#desktop-shortcut)

To have your cat join you whenever you sign in, right-click the cat or click the cat icon and select [Open at login](docs/setup.en.md#open-at-login). It’s off by default and applies only to your account.

## Privacy

DaDaCat processes key codes locally as you press and release keys. The desktop app keeps no keystroke history and does not log or upload your typing.

- **Show keystrokes on screen** briefly displays keycaps beside your cat. It’s off by default for new users. Turn it off before recording, sharing your screen or entering sensitive information.
- To stop global input, turn off **Type along in other apps** or quit the app. Your cat still responds to typing when keycaps alone are hidden.
- **External links** open in your default browser only when you select them in the menu. DaDaCat never reports clicks, stars the project for you or checks whether you’ve starred it. The app works offline without a GitHub account.

[Permissions and local data](docs/setup.en.md#permissions-and-local-data) · [Private security reports](SECURITY.md#english)

## Contribute

If you enjoy having DaDaCat on your desktop, you can [give it a star on GitHub](https://github.com/shanhe-ai/DaDaCat).

[Contributing](CONTRIBUTING.en.md) · [Automated checks](https://github.com/shanhe-ai/DaDaCat/actions) · [Project structure (Chinese)](docs/项目结构.md) · [Build instructions (Chinese)](docs/构建安装包.md)

## License

**You can use the code commercially.** Keep the [MIT copyright and permission notices](LICENSE) when distributing copies or substantial portions of the code.

**The complete app with its original assets is not licensed for resale.** The cat artwork, animations, icons and typing sounds use [CC BY-NC 4.0](素材许可.md#english-summary). For noncommercial sharing, credit the authors, link to the license and indicate any changes. For commercial use, replace the restricted assets or obtain separate permission.

[Sound sources](typingcat/assets-sound/许可清单.md) · [Third-party notices](第三方许可.md)
