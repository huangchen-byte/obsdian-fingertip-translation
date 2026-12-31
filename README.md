# Fingertip Translation

<div align="center">
  <img src="docs/screenshot.png" alt="Fingertip Translation" style="border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,0.15); max-width: 100%;">
</div>

[中文文档](docs/README_zh.md)

An Obsidian Desktop (`1.12.7+`) selection translation plugin with Youdao Dictionary word lookup, 5 free zero-config sentence translation engines, and Microsoft online neural TTS with synced word highlighting.

## Related Plugins

Check out two other Obsidian plugins by the same author:

- **[Amos Extension Manager](https://github.com/huangchen-byte/obsidian-amos-plugin-management)** - An all-in-one community plugin management and workspace enhancement suite for Obsidian Desktop, featuring offline Chinese plugin aliases and notes, on-demand plugin & theme UI translation, built-in fingertip lookup with neural TTS, GitHub Release notes viewer, and settings window size memory.
- **[Amos Git Sync](https://github.com/huangchen-byte/obsidian-amos-git-sync)** - A two-way sync and sidebar version-control plugin for Obsidian built on Git hosting REST APIs (Gitee, GitHub, GitLab, Gitea). Works on both desktop and mobile without requiring a local `git` binary.

## Features

- **Smart Word & Sentence Routing** - English words and phrases query Youdao Dictionary (Plus API with webpage fallback, phonetics, color-coded parts of speech, and exam tags such as CET-4, CET-6, TOEFL, IELTS); sentences and paragraphs (up to 2,000 characters) automatically route to full-sentence translation.
- **5 Free Zero-Config Sentence Engines** - Built-in Auto (Youdao-first with Microsoft / Tencent / MyMemory fallback), Youdao, Microsoft (Edge direct + Bing fallback), Tencent TranSmart, and Google Translate. No API key required.
- **Microsoft Online Neural TTS & Synced Highlighting** - Smart mode plays instant Youdao word audio for words/phrases and Microsoft Edge Read Aloud v2 neural TTS (with Bing `/tfettts` and local system TTS fallback) for sentences and Chinese. Includes 10 neural voices (US/UK English & Chinese), 5 speed presets (`0.8x`–`1.2x`), cumulative word-by-word highlighting during sentence playback, and TTS normalization for URLs, file paths, code symbols, and compound identifiers.
- **Flexible Triggers & Multi-Window Support** - Supports `Ctrl + Select` (default), `Direct Select`, or `Click Icon after Select`, works across Obsidian popout windows, and provides a Command Palette toggle (`切换划词查译开关`).
- **Card-Style Settings UI** - Top master switch paired with two cards ("Trigger & Lookup" and "Pronunciation & Reading"), including one-click preview buttons for US, UK, and Chinese neural voices.
- **Optional Weave Integration** - When the [Weave](https://github.com/zhuzhige123) memory plugin is enabled, both word and sentence popovers show **加入复习 / 更换牌组** to save cards into a chosen deck (no audio attachments). If Weave is not installed, the UI is unchanged.
- **Official Lookup & TTS API** - Other plugins can call `getOfficialAPI()` (`lookup`, `speak`, `getPlaybackPrefs`, `shouldAutoPlay`, `parseMarker`, `getInfo`) without opening the popover (used by Weave study UI to expand `::fingertip::word::` markers).

> **Desktop Only**: Requires Obsidian Desktop `1.12.7` or later (`isDesktopOnly: true`), as Microsoft Edge neural TTS uses Node.js `net`/`tls` sockets.

## Installation

### Method 1: GitHub Releases (Recommended)

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest [GitHub Release](https://github.com/huangchen-byte/obsdian-fingertip-translation/releases)
2. Copy all three files into your vault plugin folder:
   ```
   VaultFolder/.obsidian/plugins/fingertip-translation/
   ```
3. Reload Obsidian and enable **Fingertip Translation** in **Settings → Community plugins**

### Method 2: Build from Source

```bash
git clone https://github.com/huangchen-byte/obsdian-fingertip-translation.git
cd obsdian-fingertip-translation
npm install
npm run build
```

Then copy the generated `main.js`, `manifest.json`, and `styles.css` into `VaultFolder/.obsidian/plugins/fingertip-translation/` and enable the plugin in Obsidian settings.

## Usage

1. Select text in a note (hold `Ctrl` while selecting by default, or switch to **Direct Select** / **Click Icon after Select** in settings; toggle on/off anytime via the Command Palette command **切换划词查译开关**)
2. **Word / Phrase mode** displays phonetics, exam tags, parts of speech, and definitions; **Sentence mode** displays full-sentence translation with the active engine label and a one-click **Copy** button
3. Click the speaker button to play pronunciation (sentence playback highlights text in sync; Chinese-to-English translations also include a button to read the English translation aloud)
4. With **Auto Pronunciation** enabled, words and phrases pronounce automatically after lookup (sentences require manual click)
5. Drag the popover to reposition it; press `ESC` or click outside to close
6. When Weave is enabled, use **加入复习 / 更换牌组** at the bottom of the popover to save the word or sentence to a review deck

## Settings

| Option | Description | Default |
|--------|-------------|---------|
| Enable Fingertip Translation | Master switch for selection lookup | On |
| Trigger Mode | `Ctrl + Select` / `Direct Select` / `Click Icon after Select` | `Ctrl + Select` |
| Sentence Translation Engine | `Auto` / `Youdao` / `Microsoft (Bing)` / `Tencent TranSmart` / `Google` | `Auto` |
| Show Phonetic | Display phonetic symbols in word popovers | On |
| Phonetic Display Mode | `Both US & UK` / `Follow Accent` | `Both` |
| Show Word Categories | Display CET4, CET6, TOEFL, Gaokao, etc. tags | On |
| Pronunciation Source | `Smart (Youdao word + Microsoft neural sentence)` / `Microsoft Online Neural TTS` / `System Local TTS (offline)` | `Smart` |
| Auto Pronunciation | Auto-play pronunciation for words/phrases (sentences are manual) | Off |
| Pronunciation Accent | `US English (US)` / `UK English (UK)` | `US English` |
| Reading Speed | `0.8x` / `0.9x` / `1.0x` / `1.1x` / `1.2x` (neural & local TTS) | `1.0x` |
| US Neural Voice | `Aria` / `Jenny` / `Guy` (with Preview button) | `Aria` |
| UK Neural Voice | `Sonia` / `Ryan` (with Preview button) | `Sonia` |
| Chinese Neural Voice | `Xiaoxiao` / `Yunxi` / `Xiaoyi` / `Yunyang` / `Yunjian` (with Preview button) | `Xiaoxiao` |

## Tech Stack

- **Language**: TypeScript
- **Bundler**: esbuild
- **Testing**: Vitest + jsdom
- **Networking**: Obsidian `requestUrl()` (HTTP/CORS-free) + Node.js `net` / `tls` (Microsoft Edge Read Aloud v2 WebSocket TTS)

## Project Structure

```text
src/
├── main.ts                  # Plugin entry, lifecycle, command & multi-window watching
├── settings.ts              # Card-style settings tab
├── official-api.ts          # Third-party integration API (getOfficialAPI)
├── weave-bridge.ts          # Optional Weave detection & vocabulary card bridge
├── weave-actions.ts         # Popover Weave deck picker & save actions
├── shared/                  # Shared DOM, HTTP, clock, and guard utilities
└── fingertip/
    ├── classifier.ts        # Word vs. sentence classification & direction detection
    ├── router.ts            # Lookup routing & free sentence fallback chain
    ├── youdao.ts            # Youdao Dictionary (Plus API + webpage fallback)
    ├── sentence-engines.ts  # Youdao / Microsoft / Tencent / Google / MyMemory engines
    ├── bing-session.ts      # Bing translator session & auth token cache
    ├── engine-http.ts       # Timeout, abort, and structured error handling
    ├── controller.ts        # Multi-window selection & playback coordination
    ├── trigger-icon.ts      # Floating click-to-translate icon button
    ├── popover.ts           # Dictionary & sentence popover UI
    ├── popover-highlighter.ts # Word-by-word synced TTS highlighting
    ├── tts.ts               # Smart audio scheduler (Youdao / Neural / Browser)
    ├── edge-tts.ts          # Microsoft Edge Read Aloud v2 WebSocket synthesis
    ├── tts-chunker.ts       # Long-text chunking & SSML builder
    ├── tts-normalizer.ts    # Symbol cleanup & compound identifier expansion
    └── types.ts             # Settings schema, defaults & allowlist sanitizer

tests/                       # Vitest unit & plugin integration tests
scripts/release-notes.cjs    # CHANGELOG-based GitHub Release notes generator
styles.css                   # Popover and settings card styles
manifest.json                # Plugin manifest
CHANGELOG.md                 # Release changelog
```

## Translation & TTS Services

### Word & Phrase Lookup

- **Youdao Dictionary** — Queries `/jsonapi_s` (Plus API) first for rich definitions, US/UK phonetics, and exam tags; automatically falls back to `/w/` webpage parsing if Plus returns no match.

### Sentence Translation (up to 2,000 characters, no API key)

| Engine | Notes |
|--------|-------|
| Auto (Default) | Prefers Youdao for ≤500-char CN/EN text, then falls back through Microsoft → Tencent TranSmart → MyMemory (≤450 chars) |
| Youdao Translate | Free, direct access in mainland China |
| Microsoft Translate | Edge direct endpoint with Bing web fallback |
| Tencent TranSmart | Free, direct access in mainland China |
| Google Translate | Free (may require a proxy in mainland China) |

## Developer Guide

```bash
# Install dependencies (Node.js 22 recommended)
npm install

# Development mode (watch & inline sourcemap)
npm run dev

# Lint, typecheck, build, and test
npm run lint
npm run typecheck
npm run build
npm test
```

## License

BSD-0

## References

- [Obsidian Plugin Development Docs](https://docs.obsidian.md)
- [Youdao Dictionary](https://dict.youdao.com)
- [Microsoft Translator](https://www.bing.com/translator)
- [Tencent TranSmart](https://transmart.qq.com)
- [Google Translate](https://translate.google.com)
