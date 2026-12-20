<h1 align="center">哒哒猫 · DaDaCat</h1>
<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a></p>
<p align="center"><strong>你敲键盘，它就哒哒哒。</strong><br>一只住在屏幕角落、会跟着你打字和挪鼠标的桌面猫。</p>
<p align="center"><img src="docs/图/status.svg" alt="源码预览版 · 代码 MIT · AI 素材 CC BY-NC 4.0"></p>
<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a> ·
  <a href="#和猫玩">互动演示</a> ·
  <a href="#按键和隐私">隐私</a> ·
  <a href="#许可">许可</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/图/三只猫.png">
    <img src="docs/图/三只猫.gif" width="720" alt="橘猫敲键盘，布偶猫打哈欠，银渐层转头扶鼠标">
  </picture>
  <br><sub>从左到右依次是橘猫、布偶猫和银渐层。演示选自桌面版的实际动画，猫咪画面由 AI 生成。</sub>
</p>

## 和猫玩

哒哒猫会根据你按下的键位选择左爪或右爪，打得快了就[两只爪子轮着敲](docs/图/橘猫打字.gif)。鼠标一动，它会转头追着光标看，还会伸出爪子搭在鼠标上。

| 想休息一会儿？ | 想换个搭档？ |
| :---: | :---: |
| <img src="docs/图/撸猫.gif" width="352" alt="布偶猫躺在键盘后翻肚皮，伸出小爪子"> | <img src="docs/图/换猫.gif" width="352" alt="布偶猫走进来，接替橘猫坐到键盘前"> |
| 右键选「撸猫」，摸摸头、揉揉肚子 | 点菜单里的猫名，看看它们怎么交班 |

还能拿逗猫棒和它玩，把它拎到别处，或打开「鼠标穿透锁定」，让鼠标点到猫后面的窗口。找不到猫时，点菜单栏或任务栏的猫头图标，选择「挪位置」→「放回右下角」。

## 快速开始

**当前提供源码预览，暂未发布对应的安装包。** 首次安装需要联网下载依赖。装好后，三只内置猫都可以离线使用，无需登录。

[下载源码 ZIP](https://github.com/shanhe-ai/DaDaCat/archive/refs/heads/main.zip) · [项目仓库](https://github.com/shanhe-ai/DaDaCat) · [反馈问题](https://github.com/shanhe-ai/DaDaCat/issues)

**让 AI 助手代装**　把下面这段话发给能操作本机文件和终端的助手。

```text
请只从 https://github.com/shanhe-ai/DaDaCat 安装哒哒猫（DaDaCat）源码版。
先读仓库里的 AGENTS.md 和 docs/源码运行.md。
请用中文说明安装位置、下载内容和所需权限，等我同意后再安装。
在桌面创建带橘猫图标的「哒哒猫」快捷方式，启动后告诉我验证结果。
```

**自己安装**　推荐把源码 ZIP 解压到准备长期保留的文件夹，省去 Git 历史占用的空间。已有完整源码可直接使用。准备好 Node.js 22.12 或更高版本和 npm，再按[源码运行指南](docs/源码运行.md)安装。

| 平台 | 运行指南 | 验证情况 |
| --- | --- | --- |
| macOS 13 及以上 | [在 Mac 上运行](docs/源码运行.md#macos) | Apple 芯片和 Intel 分别运行自动测试，输入监控需本人授权 |
| Windows 10 / 11（x64） | [在 Windows 上运行](docs/源码运行.md#windows) | 自动测试覆盖 x64，通常无需额外授权，真机跟打待验证 |

**切换语言**　桌面版默认跟随系统。右键点猫，或点菜单栏、任务栏里的猫头图标，打开「语言」（Language 或 言語），选择简体中文、English 或日本語。切换后立即生效，下次打开会保留。桌面快捷方式仍叫「哒哒猫」。

快捷方式建好后，双击桌面上的橘猫即可再次启动。请把项目文件夹留在原位。Mac 用户需亲自开启「输入监控」，猫才能在你使用其他软件时跟打。[已有源码版，补建图标](docs/源码运行.md#桌面快捷方式)

想一登录电脑就见到猫？右键点猫或点猫头图标，勾选[开机自动启动](docs/源码运行.md#开机自动启动)。这个选项默认关闭，只对当前账户生效。

## 按键和隐私

跟打时，桌面端在本机处理按键编号和按下、松开事件，不保留逐键历史，不把按键写进日志或上传。

- **只看猫敲键盘**。新用户默认关闭「显示按键」。开启后键帽会短暂出现在猫旁边，录屏、共享屏幕或输入敏感信息前请确认已关闭。
- **停止全局跟打**。取消勾选「在别的软件里打字也跟着敲」，或退出应用。只关闭键帽仍会触发打字动画。
- 只有点选菜单里的**外部链接**时，哒哒猫才会打开默认浏览器。它不会替你点 Star、检查你是否点过或上报点击。无需登录 GitHub，离线也能用。

[查看权限、设置和实现代码](docs/源码运行.md#权限和本机数据) · [私下反馈安全问题](SECURITY.md)

## 参与开发

如果你喜欢这只桌面猫，欢迎在 [GitHub](https://github.com/shanhe-ai/DaDaCat) 上给哒哒猫点一颗 ⭐ Star。

[贡献指南](CONTRIBUTING.md) · [自动检查](https://github.com/shanhe-ai/DaDaCat/actions) · [项目结构](docs/项目结构.md) · [构建安装包](docs/构建安装包.md)

## 许可

**代码可以商用。** 你可以修改源代码并用于收费产品，分发代码或其实质性部分时须保留 [MIT 版权和许可声明](LICENSE)。

**整套哒哒猫不能直接转售。** 三只猫的画面、动画、图标和打字声等按 [CC BY-NC 4.0](素材许可.md) 提供，非商业分享时请署名、附上许可链接并注明改动。商用前请替换受限素材或另获授权。

[声音来源](typingcat/assets-sound/许可清单.md) · [第三方许可](第三方许可.md)
