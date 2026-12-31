// @vitest-environment jsdom
import type { App } from "obsidian";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FINGERTIP_DEFAULTS, resetBingSessionCache, resetEdgeClockSkew, setEdgeTtsFetcherForTest, stopAll } from "../src/fingertip";
import FingertipTranslationPlugin from "../src/main";
import { TranslationSettingTab } from "../src/settings";
import {
  lastOpenedMenus,
  noticeMessages,
  resetMenus,
  resetNotices,
  setRequestHandler,
} from "./obsidian-runtime";

function createTestPlugin(opts?: {
  initialData?: unknown;
  weaveApi?: Record<string, unknown> | null;
}) {
  const commands: Array<{ id: string; name: string; callback: () => void }> = [];
  const tabs: TranslationSettingTab[] = [];
  let savedData: unknown = opts?.initialData ?? null;

  const mockApp = {
    plugins: {
      getPlugin: (id: string) => {
        if (id === "weave" && opts?.weaveApi) {
          return { getOfficialAPI: () => opts.weaveApi };
        }
        return undefined;
      },
    },
    workspace: {
      containerEl: document.body,
      iterateAllLeaves: () => {},
      onLayoutReady: (cb: () => void) => cb(),
      on: () => ({}),
    },
  } as unknown as App;

  const plugin = new FingertipTranslationPlugin(mockApp, {
    id: "fingertip-translation",
    name: "Fingertip Translation",
    version: "1.3.1",
    minAppVersion: "1.12.7",
    description: "",
    author: "amos",
    isDesktopOnly: true,
  });

  plugin.loadData = async () => savedData;
  plugin.saveData = async (next) => {
    savedData = next;
  };
  plugin.addCommand = (cmd) => {
    commands.push(cmd as { id: string; name: string; callback: () => void });
    return cmd as never;
  };
  plugin.addSettingTab = (tab) => {
    tabs.push(tab as TranslationSettingTab);
  };

  return { plugin, mockApp, commands, tabs, getSavedData: () => savedData };
}

function mockSelection(doc: Document, text: string, rect = { left: 100, top: 200, width: 40, height: 18 }): void {
  const win = doc.defaultView!;
  const fakeRange = {
    getBoundingClientRect: () => ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  };
  vi.spyOn(win, "getSelection").mockReturnValue({
    toString: () => text,
    rangeCount: text ? 1 : 0,
    getRangeAt: () => fakeRange as unknown as Range,
  } as unknown as Selection);
}

beforeEach(() => {
  resetNotices();
  resetMenus();
  resetBingSessionCache();
  resetEdgeClockSkew();
  setEdgeTtsFetcherForTest(async () => {
    throw new Error("mock-edge-disabled");
  });
  setRequestHandler(async () => {
    throw new Error("测试未配置 mock 响应");
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  setEdgeTtsFetcherForTest(null);
  resetEdgeClockSkew();
  stopAll();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("独立插件生命周期、向后兼容、Weave 集成、官方 API 与卡片设置页", () => {
  test("兼容加载老版扁平 data.json 并补齐新增配置默认值", async () => {
    const { plugin } = createTestPlugin({
      initialData: {
        triggerMode: "auto",
        ttsService: "browser",
        autoPlayTTS: true,
        accent: "uk",
        showPhonetic: false,
        phoneticMode: "single",
        showCategory: false,
        translationService: "bing",
      },
    });

    await plugin.onload();
    expect(plugin.settings).toEqual({
      ...FINGERTIP_DEFAULTS,
      enabled: true,
      triggerMode: "auto",
      ttsService: "browser",
      autoPlayTTS: true,
      accent: "uk",
      showPhonetic: false,
      phoneticMode: "single",
      showCategory: false,
    });
    plugin.onunload();
  });

  test("ctrl/auto 触发、命令开关控制、Escape 与外部点击关闭", async () => {
    const { plugin, commands } = createTestPlugin();
    setRequestHandler(async () => ({
      status: 200,
      json: {
        simple: { query: "test", word: [{ usphone: "test", ukphone: "test" }] },
        ec: { exam_type: ["CET4"], word: { trs: [{ pos: "n.", tran: "测试" }] } },
      },
    }));

    await plugin.onload();
    plugin.watchDocument(document);

    mockSelection(document, "test");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: false }));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector(".fingertip-translation-popover")).toBeNull();

    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));
    await vi.waitFor(() => {
      const el = document.querySelector(".fingertip-translation-popover");
      expect(el).not.toBeNull();
      expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
    });

    const popover = document.querySelector<HTMLElement>(".fingertip-translation-popover")!;
    expect(popover.querySelector(".popover-original")?.textContent).toBe("test");
    expect(popover.querySelectorAll(".phonetic-item")).toHaveLength(2);
    expect(popover.querySelector(".category-tag")?.textContent).toBe("CET4");
    expect(popover.querySelector(".popover-actions")).toBeNull();

    const playSpy = vi.spyOn(plugin.fingertip, "playTTS");
    popover.querySelectorAll<HTMLButtonElement>("button.phonetic-tts")[1]!.click();
    expect(playSpy).toHaveBeenCalledWith("test", "uk", window, expect.any(Function));
    expect(plugin.settings.accent).toBe("us");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".fingertip-translation-popover")).toBeNull();

    // 命令切换关闭状态后不再触发查词
    const toggleCmd = commands.find((c) => c.id === "toggle-translation");
    expect(toggleCmd).toBeDefined();
    toggleCmd!.callback();
    await vi.waitFor(() => {
      expect(plugin.settings.enabled).toBe(false);
      expect(noticeMessages).toContain("已关闭划词查译");
    });

    const reqSpy = vi.fn(async () => ({ status: 200, json: {} }));
    setRequestHandler(reqSpy);
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(reqSpy).not.toHaveBeenCalled();

    plugin.onunload();
  });

  test("Weave 启用时，word 模式与 sentence 模式均渲染「加入复习」操作栏且点击 .menu 不误关悬浮窗", async () => {
    const upsertCalls: Array<Record<string, unknown>> = [];
    const { plugin } = createTestPlugin({
      weaveApi: {
        getInfo: () => ({ capabilities: { upsertVocabularyTerm: true } }),
        listDecks: async () => ({
          success: true,
          decks: [
            { id: "d1", name: "生词本" },
            { id: "d2", name: "技术英语" },
          ],
        }),
        listVocabularyTerms: async () => ({
          success: true,
          terms: [],
        }),
        upsertVocabularyTerm: async (params: Record<string, unknown>) => {
          upsertCalls.push(params);
          return { success: true, created: true, cardId: "card-1" };
        },
      },
    });

    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("dict.youdao.com/jsonapi_s") && req.url.includes("q=resilient")) {
        return {
          status: 200,
          json: {
            simple: { query: "resilient", word: [{ usphone: "rɪˈzɪliənt", ukphone: "rɪˈzɪliənt" }] },
            ec: { word: { trs: [{ pos: "adj.", tran: "有弹性的" }] } },
          },
        };
      }
      if (req.url.includes("dict.youdao.com/jsonapi_s")) {
        return {
          status: 200,
          json: { fanyi: { tran: "构建高可用的路由器。" } },
        };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    await plugin.onload();
    plugin.watchDocument(document);

    // 1. word 模式渲染「加入复习」并测试 Menu 选牌组
    mockSelection(document, "resilient");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));
    await vi.waitFor(() => {
      const el = document.querySelector(".fingertip-translation-popover");
      expect(el).not.toBeNull();
      expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
    });

    const wordPopover = document.querySelector<HTMLElement>(".fingertip-translation-popover")!;
    const wordSaveBtn = wordPopover.querySelector<HTMLButtonElement>("button.fingertip-weave-save-btn");
    expect(wordSaveBtn).not.toBeNull();
    wordSaveBtn!.click();

    await vi.waitFor(() => {
      expect(lastOpenedMenus).toHaveLength(1);
    });

    // 等待 scheduleOutsideDismiss 绑定完成，点击 .menu 内部不应关闭悬浮窗
    await new Promise((r) => setTimeout(r, 25));
    const menuEl = document.querySelector<HTMLElement>(".menu")!;
    expect(menuEl).not.toBeNull();
    menuEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(document.querySelector(".fingertip-translation-popover")).toBe(wordPopover);

    // 选择「技术英语」牌组并写入
    const techDeckItem = [...menuEl.querySelectorAll<HTMLElement>(".menu-item")].find(
      (item) => item.textContent === "技术英语",
    )!;
    techDeckItem.click();
    await vi.waitFor(() => {
      expect(upsertCalls).toHaveLength(1);
      expect(wordPopover.querySelector(".popover-weave-deck")?.textContent).toBe("已在：技术英语");
      expect(wordSaveBtn!.textContent).toContain("更换牌组");
    });
    expect(upsertCalls[0]).toMatchObject({
      term: "resilient",
      gloss: "adj. 有弹性的",
      phonetic: "rɪˈzɪliənt",
      deckName: "技术英语",
    });

    // 2. sentence 模式下 .popover-actions 位于 .popover-footer 下方
    mockSelection(document, "Build a resilient router.");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));
    await vi.waitFor(() => {
      const el = document.querySelector(".fingertip-translation-popover.fingertip-mode-sentence");
      expect(el).not.toBeNull();
      expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
    });

    const sentencePopover = document.querySelector<HTMLElement>(".fingertip-translation-popover.fingertip-mode-sentence")!;
    const footerEl = sentencePopover.querySelector(".popover-footer");
    const actionsEl = sentencePopover.querySelector(".popover-actions");
    expect(footerEl).not.toBeNull();
    expect(actionsEl).not.toBeNull();
    expect(footerEl!.nextElementSibling).toBe(actionsEl);

    plugin.onunload();
  });

  test("getOfficialAPI 对外接口兼容新路由与新语音系统", async () => {
    const { plugin } = createTestPlugin({
      initialData: {
        ttsService: "bing",
        accent: "uk",
        autoPlayTTS: true,
      },
    });
    await plugin.onload();

    const api = plugin.getOfficialAPI();
    expect(api.getInfo()).toEqual({
      apiVersion: "1",
      pluginVersion: "1.3.1",
      capabilities: { lookup: true, speak: true },
    });
    expect(api.getPlaybackPrefs()).toMatchObject({
      autoPlayTTS: true,
      accent: "uk",
      ttsService: "bing",
      translationService: "youdao",
    });
    expect(api.shouldAutoPlay()).toBe(true);
    expect(api.parseMarker("back\n::fingertip::resilient::\n#weave-vocab")).toEqual({ term: "resilient" });

    const emptyRes = await api.lookup("   ");
    expect(emptyRes.ok).toBe(false);

    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("dict.youdao.com/jsonapi_s")) {
        return {
          status: 200,
          json: {
            simple: { query: "apple", word: [{ usphone: "ˈæpl", ukphone: "ˈæpl" }] },
            ec: { exam_type: ["CET4"], word: { trs: [{ pos: "n.", tran: "苹果" }] } },
          },
        };
      }
      if (req.url.includes("edge.microsoft.com/translate/translatetext")) {
        return { status: 200, json: [{ translations: [{ text: "微软译文" }] }] };
      }
      if (req.url.includes("api.mymemory.translated.net/get")) {
        return {
          status: 200,
          json: { responseStatus: 200, quotaFinished: false, responseData: { translatedText: "记忆译文" } },
        };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    const ydRes = await api.lookup("apple");
    expect(ydRes).toMatchObject({
      ok: true,
      term: "apple",
      source: "plus",
      categories: ["CET4"],
    });

    const bingRes = await api.lookup("hello", { service: "bing" });
    expect(bingRes).toEqual({
      ok: true,
      term: "hello",
      translation: "微软译文",
      source: "bing",
    });

    const mmRes = await api.lookup("hello", { service: "mymemory" });
    expect(mmRes).toEqual({
      ok: true,
      term: "hello",
      translation: "记忆译文",
      source: "mymemory",
    });

    const speakSpy = vi.spyOn(plugin.fingertip, "playTTS").mockImplementation(() => {});
    api.speak("resilient");
    expect(speakSpy).toHaveBeenCalledWith("resilient", undefined, window);

    plugin.onunload();
  });

  test("icon 模式：划选仅显示图标不发请求，支持多种关闭方式，左键点击后查词并保留选区", async () => {
    const { plugin } = createTestPlugin({
      initialData: { triggerMode: "icon" },
    });
    const reqSpy = vi.fn(async () => ({
      status: 200,
      json: {
        simple: { query: "hello", word: [{ usphone: "həˈloʊ", ukphone: "həˈləʊ" }] },
        ec: { exam_type: ["CET4"], word: { trs: [{ pos: "int.", tran: "你好" }] } },
      },
    }));
    setRequestHandler(reqSpy);

    await plugin.onload();
    plugin.watchDocument(document);

    // 右键抬起不显示图标
    mockSelection(document, "hello");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 2, clientX: 120, clientY: 210 }));
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();
    expect(reqSpy).not.toHaveBeenCalled();

    // 左键划选后仅显示悬浮图标，不触发翻译请求
    const showIcon = () => {
      mockSelection(document, "hello");
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0, clientX: 120, clientY: 210 }));
      return document.querySelector<HTMLButtonElement>("button.fingertip-trigger-icon");
    };

    let icon = showIcon();
    expect(icon).not.toBeNull();
    expect(icon?.title).toBe("翻译选中内容");
    expect(icon?.style.left).toBe("130px");
    expect(icon?.style.top).toBe("196px");
    expect(reqSpy).not.toHaveBeenCalled();

    // 外部点击关闭
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();
    expect(reqSpy).not.toHaveBeenCalled();

    // Escape 关闭
    expect(showIcon()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();

    // 非冒泡子节点滚动（捕获阶段监听）关闭
    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    expect(showIcon()).not.toBeNull();
    scroller.dispatchEvent(new Event("scroll", { bubbles: false }));
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();

    // 窗口 resize 关闭
    expect(showIcon()).not.toBeNull();
    window.dispatchEvent(new Event("resize"));
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();

    // selectionchange：选区仍非空（模拟 Ctrl+C）时保持可见，清空选区时隐藏
    expect(showIcon()).not.toBeNull();
    document.dispatchEvent(new Event("selectionchange"));
    expect(document.querySelector("button.fingertip-trigger-icon")).not.toBeNull();
    mockSelection(document, "");
    document.dispatchEvent(new Event("selectionchange"));
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();

    // 停用总开关、切换触发方式、注销文档均清理图标
    expect(showIcon()).not.toBeNull();
    await plugin.saveSettings({ enabled: false });
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();

    await plugin.saveSettings({ enabled: true });
    expect(showIcon()).not.toBeNull();
    await plugin.saveSettings({ triggerMode: "ctrl" });
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();

    await plugin.saveSettings({ triggerMode: "icon" });
    expect(showIcon()).not.toBeNull();
    plugin.unwatchDocument(document);
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();
    expect(reqSpy).not.toHaveBeenCalled();

    // 重新监听并左键点击图标：mousedown 阻止默认以保留选区，click 后隐藏图标并弹出译文
    plugin.watchDocument(document);
    icon = showIcon();
    expect(icon).not.toBeNull();
    const downEvt = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
    icon!.dispatchEvent(downEvt);
    expect(downEvt.defaultPrevented).toBe(true);
    expect(document.querySelector("button.fingertip-trigger-icon")).toBe(icon);

    icon!.click();
    expect(document.querySelector("button.fingertip-trigger-icon")).toBeNull();
    await vi.waitFor(() => {
      const el = document.querySelector(".fingertip-translation-popover");
      expect(el).not.toBeNull();
      expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
    });
    expect(reqSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".popover-original")?.textContent).toBe("hello");
    expect(document.querySelector(".popover-translation")?.textContent).toContain("你好");

    plugin.onunload();
  });

  test("TranslationSettingTab 渲染卡片式布局：总开关置灰联动、无 AI service 选项、browser TTS 隐藏神经音色", async () => {
    const { plugin, tabs } = createTestPlugin();
    await plugin.onload();

    const tab = tabs[0]!;
    tab.display();

    const root = tab.containerEl.querySelector<HTMLElement>(".ft-settings")!;
    expect(root).not.toBeNull();
    expect(root.querySelectorAll(".ft-card")).toHaveLength(2);
    expect(root.querySelector(".ft-status-card")).not.toBeNull();

    const selects = [...root.querySelectorAll<HTMLSelectElement>("select")];
    const triggerSelect = selects.find((s) => [...s.options].some((o) => o.value === "icon"))!;
    expect([...triggerSelect.options].map((o) => o.value)).toEqual(["ctrl", "auto", "icon"]);
    const sentenceSelect = selects.find((s) => [...s.options].some((o) => o.value === "tencent"))!;
    expect([...sentenceSelect.options].map((o) => o.value)).toEqual([
      "auto",
      "youdao",
      "microsoft",
      "tencent",
      "google",
    ]);

    // 切换 TTS 为 browser 时隐藏微软神经音色子区域
    const ttsSelect = selects.find((s) => [...s.options].some((o) => o.value === "browser"))!;
    const voiceGroup = root.querySelector<HTMLElement>(".ft-sub-group")!;
    expect(voiceGroup.hidden).toBe(false);
    ttsSelect.value = "browser";
    ttsSelect.dispatchEvent(new Event("change"));
    await vi.waitFor(() => {
      expect(root.querySelector<HTMLElement>(".ft-sub-group")!.hidden).toBe(true);
    });

    // 关闭总开关后，下方两张卡片置为 disabled
    const masterToggle = root.querySelector<HTMLInputElement>(".ft-status-card input[type='checkbox']")!;
    masterToggle.checked = false;
    masterToggle.dispatchEvent(new Event("change"));
    await vi.waitFor(() => {
      const cards = [...root.querySelectorAll<HTMLElement>(".ft-card")];
      expect(cards.every((c) => c.dataset.disabled === "true")).toBe(true);
    });

    plugin.onunload();
  });
});
