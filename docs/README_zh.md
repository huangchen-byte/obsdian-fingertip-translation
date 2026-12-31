# Fingertip Translation - 划词翻译插件

<div align="center">
  <img src="screenshot.png" alt="Fingertip Translation" style="border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.15); max-width: 100%;">
</div>

[English Documentation](../README.md)

面向 Obsidian 桌面端（`1.12.7+`）的划词查译插件，集成有道词典查词、5 种免配置免费整句翻译引擎，以及支持逐词同步高亮的微软在线神经语音朗读。

## 相关插件推荐

欢迎体验同作者的另外两款 Obsidian 插件：

- **[Amos Extension Manager](https://github.com/huangchen-byte/obsidian-amos-plugin-management)** - 面向 Obsidian 桌面端的第三方插件管理增强工具，集成离线中文译注、插件与主题界面按需汉化、内置划词查译与语音朗读、GitHub Release 更新说明查看与设置窗口尺寸记忆。
- **[Amos Git Sync](https://github.com/huangchen-byte/obsidian-amos-git-sync)** - 基于 Git 托管平台 REST API（Gitee / GitHub / GitLab / Gitea）的 Obsidian 双向同步与侧边栏版本控制插件，无需本地安装 `git` 客户端，桌面端与移动端均可使用。

## 功能特点

- **词句智能路由** - 划选英文单词与短语走有道词典（Plus 接口优先、网页版自动回退，展示音标、词性着色及 CET-4/CET-6/TOEFL/雅思等考试标签）；划选句子或段落（最长 2000 字符）自动切换整句翻译。
- **5 种免配置免费整句引擎** - 内置自动（有道优先并自动回退微软 / 腾讯 / MyMemory）、有道翻译、微软翻译（Edge 直连 + Bing 回退）、腾讯交互翻译与 Google 翻译，无需填写 API Key，开箱即用。
- **微软在线神经语音与逐词同步高亮** - 智能音源模式下，英文单词/短语秒播有道音频，长句与中文自动切换 Microsoft Edge Read Aloud v2 神经语音（自动回退 Bing `/tfettts` 与本机离线 TTS）；提供 10 款美式/英式/中文神经音色与 5 档语速（`0.8x`–`1.2x`），长句朗读支持原文及中译英译文逐词累计高亮，并内置 URL、路径、代码符号清洗与复合技术标识符拆读。
- **灵活触发与多窗口兼容** - 支持 `Ctrl + 划选`（默认）、`直接划选` 与 `划选后点击图标`，兼容弹出窗口与独立窗口，并提供命令面板快捷开关（`切换划词查译开关`）。
- **卡片式设置界面** - 顶置总开关状态条 +「触发与查译」「发音与朗读」双卡片布局，美式/英式/中文神经音色均支持一键试听。
- **可选 Weave 联动** - 检测到 [Weave](https://github.com/zhuzhige123) 记忆插件启用时，单词与整句悬浮窗底部均显示 **加入复习 / 更换牌组**，可将词条或句子保存到指定牌组（不含音频附件）；未安装 Weave 时界面保持原样。
- **官方对外 API** - 第三方插件可调用 `getOfficialAPI()`（`lookup`、`speak`、`getPlaybackPrefs`、`shouldAutoPlay`、`parseMarker`、`getInfo`）直接查词与朗读，无需弹出悬浮窗（供 Weave 学习界面展开 `::fingertip::word::` 标记）。

> **桌面端限定**：需要 Obsidian 桌面端 `1.12.7` 及以上版本（`isDesktopOnly: true`），微软在线神经语音依赖桌面端 Node.js `net`/`tls` 套接字能力。

## 安装

### 方法一：从 GitHub Releases 安装（推荐）

1. 前往 [GitHub Releases](https://github.com/huangchen-byte/obsdian-fingertip-translation/releases) 下载最新版本的 `main.js`、`manifest.json`、`styles.css`
2. 将上述三个文件复制到你的保险库插件目录：
   ```
   VaultFolder/.obsidian/plugins/fingertip-translation/
   ```
3. 重载 Obsidian，在 **设置 → 社区插件** 中启用 **Fingertip Translation**

### 方法二：从源码构建

```bash
git clone https://github.com/huangchen-byte/obsdian-fingertip-translation.git
cd obsdian-fingertip-translation
npm install
npm run build
```

构建完成后，将根目录的 `main.js`、`manifest.json`、`styles.css` 复制到 `VaultFolder/.obsidian/plugins/fingertip-translation/` 并在 Obsidian 设置中启用插件。

## 使用方法

1. 在笔记中划选需要翻译的文本（默认按住 `Ctrl` 并划选，可在设置中切换为「直接划选」或「划选后点击图标」；也可通过命令面板运行 **切换划词查译开关** 随时启停）
2. **查词模式**显示音标、考试标签、词性与释义；**整句模式**显示译文、当前引擎标签及一键 **复制** 按钮
3. 点击发音按钮可手动朗读（长句朗读支持逐词累计高亮；中译英结果同时提供英文译文朗读按钮）
4. 开启「自动发音」后，单词或短语查词成功自动播放发音（长句需手动点击朗读）
5. 拖拽悬浮窗可调整位置；按 `ESC` 或点击外部区域关闭悬浮窗
6. 若已启用 Weave，点击悬浮窗底部的 **加入复习 / 更换牌组** 即可加入复习牌组

## 设置选项

| 选项 | 说明 | 默认值 |
|------|------|--------|
| 启用划词查译 | 插件划词查译总开关 | 开启 |
| 划词触发方式 | `Ctrl + 划选` / `直接划选` / `划选后点击图标` | `Ctrl + 划选` |
| 句子翻译源 | `自动` / `有道翻译` / `微软翻译（Bing）` / `腾讯交互翻译` / `Google 翻译` | `自动` |
| 显示音标 | 是否在查词结果中显示音标 | 开启 |
| 音标显示模式 | `同时显示美式和英式` / `跟随发音口音设置` | `同时显示美式和英式` |
| 显示单词类别 | 显示 CET4、CET6、TOEFL、考研等考试标签 | 开启 |
| 发音来源 | `智能（单词有道 + 句子微软神经语音）` / `微软在线神经语音（词句统一）` / `本机系统 TTS（离线）` | `智能` |
| 自动发音 | 单词或短语查词成功后自动发音（长句需手动点击） | 关闭 |
| 发音口音 | `美式英语 (US)` / `英式英语 (UK)` | `美式英语 (US)` |
| 朗读语速 | `0.8x` / `0.9x` / `1.0x` / `1.1x` / `1.2x`（适用于神经语音与本机 TTS） | `1.0x` |
| 美式神经音色 | `Aria` / `Jenny` / `Guy`（支持一键试听） | `Aria` |
| 英式神经音色 | `Sonia` / `Ryan`（支持一键试听） | `Sonia` |
| 中文神经音色 | `晓晓` / `云希` / `晓伊` / `云扬` / `云健`（支持一键试听） | `晓晓` |

## 技术栈

- **语言**：TypeScript
- **打包**：esbuild
- **测试**：Vitest + jsdom
- **网络**：Obsidian `requestUrl()`（绕过 CORS）+ Node.js `net` / `tls`（微软 Edge Read Aloud v2 WebSocket 语音合成）

## 项目结构

```text
src/
├── main.ts                  # 插件主入口、生命周期、命令与多窗口监听
├── settings.ts              # 卡片式设置界面
├── official-api.ts          # 第三方插件集成接口（getOfficialAPI）
├── weave-bridge.ts          # 可选 Weave 探测与词卡桥接
├── weave-actions.ts         # 悬浮窗底部 Weave 牌组选择与保存交互
├── shared/                  # 通用 DOM、HTTP、时钟与类型守卫工具
└── fingertip/
    ├── classifier.ts        # 词句分类与中英方向检测
    ├── router.ts            # 查词/整句路由与免费引擎回退链
    ├── youdao.ts            # 有道词典（Plus 接口 + 网页版回退）
    ├── sentence-engines.ts  # 有道 / 微软 / 腾讯 / Google / MyMemory 整句引擎
    ├── bing-session.ts      # Bing 翻译会话与鉴权缓存
    ├── engine-http.ts       # 超时、取消与结构化错误处理
    ├── controller.ts        # 多窗口划词与朗读调度
    ├── trigger-icon.ts      # 划选后悬浮翻译触发图标组件
    ├── popover.ts           # 词典与整句悬浮窗 UI
    ├── popover-highlighter.ts # 朗读逐词同步高亮
    ├── tts.ts               # 智能发音调度（有道 / 神经语音 / 本机 TTS）
    ├── edge-tts.ts          # Microsoft Edge Read Aloud v2 WebSocket 语音合成
    ├── tts-chunker.ts       # 长文本分片与 SSML 构造
    ├── tts-normalizer.ts    # 符号清洗与复合技术标识符拆读
    └── types.ts             # 设置类型、默认值与白名单校验

tests/                       # Vitest 单元测试与插件集成测试
scripts/release-notes.cjs    # 基于 CHANGELOG 的 Release 说明生成脚本
styles.css                   # 悬浮窗与设置卡片样式
manifest.json                # 插件清单
CHANGELOG.md                 # 版本更新日志
```

## 翻译与发音服务说明

### 单词与短语查词

- **有道词典**：优先请求 `/jsonapi_s`（Plus 接口）获取完整释义、美英音标与考试标签；未命中或返回异常时自动回退 `/w/` 网页解析。

### 整句翻译（最长 2000 字符，无需 API Key）

| 引擎 | 说明 |
|------|------|
| 自动（默认） | 500 字内中英句优先走有道整句，超长或失败时按 微软 → 腾讯交互翻译 → MyMemory（450 字内）依次回退 |
| 有道翻译 | 免费，国内直连 |
| 微软翻译 | Edge 直连，异常时回退 Bing 网页接口 |
| 腾讯交互翻译 | 免费，国内直连 |
| Google 翻译 | 免费，国内环境通常需要代理 |

## 开发者指南

```bash
# 安装依赖（推荐 Node.js 22）
npm install

# 开发模式（监听文件变化并输出 inline sourcemap）
npm run dev

# 代码检查、类型检查、生产构建与测试
npm run lint
npm run typecheck
npm run build
npm test
```

## License

BSD-0

## 参考

- [Obsidian 插件开发文档](https://docs.obsidian.md)
- [有道词典](https://dict.youdao.com)
- [微软翻译](https://www.bing.com/translator)
- [腾讯交互翻译](https://transmart.qq.com)
- [Google 翻译](https://translate.google.com)
