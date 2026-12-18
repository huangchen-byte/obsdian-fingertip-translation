# Fingertip Translation

桌面端 Obsidian 划词查译插件（`id: fingertip-translation`，`minAppVersion: 1.12.7`，`isDesktopOnly: true`）。核心能力为有道词典查词、多源免配置整句翻译、微软在线神经语音（Edge Read Aloud v2 + Bing 回退 + 本机 TTS）、卡片式设置与可选 Weave 联动。

## 环境与命令

- **运行时**：Node.js 22（CI 与 Release 工作流均固定使用 Node 22）、npm、esbuild、TypeScript、Vitest + jsdom
- **常用命令**：
  - `npm install`：安装依赖
  - `npm run dev`：esbuild 监听构建（inline sourcemap）
  - `npm run build`：类型检查 + 生产打包输出 `main.js`
  - `npm run typecheck`：`tsc -noEmit -skipLibCheck`
  - `npm run lint`：ESLint（`eslint-plugin-obsidianmd`；中文 UI 已关闭 `obsidianmd/ui/sentence-case`）
  - `npm test`：Vitest 单元测试与插件集成测试
  - `npm run version`：执行 `version-bump.mjs`，同步 `manifest.json` 与 `versions.json`

## 目录结构

```text
src/
  main.ts               # 插件生命周期、toggle-translation 命令、跨窗口监听、getOfficialAPI()
  settings.ts           # 卡片式设置面板 TranslationSettingTab
  official-api.ts       # 对外只读偏好/查词/发音/标记解析接口（供 Weave 等插件调用）
  weave-bridge.ts       # Weave 插件能力探测与词卡读写桥接
  weave-actions.ts      # 悬浮窗底部「加入复习 / 更换牌组」交互挂载
  fingertip/            # 划词引擎：classifier / router / youdao / sentence-engines / bing-session
                        # 交互与语音：controller / popover / popover-highlighter / tts / edge-tts / tts-chunker / tts-normalizer / types
  shared/               # DOM、HTTP、时钟与类型守卫工具
tests/                  # Vitest + jsdom 单元测试与集成测试（含 Obsidian 运行时桩）
scripts/
  release-notes.cjs     # 从 CHANGELOG.md 抽取对应版本说明并拼接 compare 链接
```

## 开发约束

- **构建产物与隐私文件**：禁止提交 `main.js`、`*.map`、`data.json`、`node_modules/`；发布三件套为根目录的 `main.js`、`manifest.json`、`styles.css`。
- **桌面端边界**：`manifest.json` 固定 `isDesktopOnly: true`；`src/fingertip/edge-tts.ts` 依赖 Node `node:crypto`、`node:net`、`node:tls` 直连 WebSocket，其余网络请求优先走 Obsidian `requestUrl()`。
- **稳定契约**：发布后不得修改插件 ID（`fingertip-translation`）、命令 ID（`toggle-translation`），以及 `getOfficialAPI()` 的向后兼容签名。
- **配置与清理**：持久化配置经 `fingertipData()` 白名单清洗；所有监听器、定时器与悬浮窗资源必须通过 `this.register*` 或 `FingertipController.dispose()` 幂等释放，多窗口场景需使用 `activeDocument` / `activeWindow`。
- **外部请求与隐私**：不得引入未披露的遥测、远程代码执行或未经触发的保险库内容上传；新增外部服务需同步更新文档披露。
- **类型安全**：遵守 `tsconfig.json` 现有严格选项（`noImplicitAny`、`strictNullChecks`、`noUncheckedIndexedAccess`、`useUnknownInCatchVariables` 等）；变更逻辑须补齐 `tests/` 用例。

## 版本与发布

1. 同步更新 `package.json`、`manifest.json` 与 `versions.json` 版本号（可配合 `npm version` / `npm run version`）。
2. 在 `CHANGELOG.md` 顶部新增 `# <x.y.z>` 段落（缺失或为空会导致发布脚本中止）。
3. 本地运行 `npm run lint`、`npm run build`、`npm test` 全部通过。
4. 创建**不带 `v` 前缀**的纯数字 Git tag（与 `manifest.json` 的 `version` 完全一致，例如 `1.3.1`）并推送：`git push origin <x.y.z>`。
5. `.github/workflows/release.yml` 自动校验版本、执行 `lint` / `build` / `test`、由 `scripts/release-notes.cjs` 生成 Release 正文、发布 `main.js` / `manifest.json` / `styles.css` 并生成产物溯源签名；如漏触发可通过 GitHub Actions `workflow_dispatch` 手动补发。

## 本地手动验证

将构建后的 `main.js`、`manifest.json`、`styles.css` 复制到 `<Vault>/.obsidian/plugins/fingertip-translation/`，在 Obsidian 重载并启用插件。
