import { Notice, PluginSettingTab, Setting, type App } from "obsidian";
import {
  FINGERTIP_DEFAULTS,
  type FingertipAccent,
  type FingertipBingVoiceEnGb,
  type FingertipBingVoiceEnUs,
  type FingertipBingVoiceZh,
  type FingertipConfig,
  type FingertipPhoneticMode,
  type FingertipSentenceEngine,
  type FingertipTriggerMode,
  type FingertipTtsRate,
  type FingertipTtsService,
} from "./fingertip";
import type FingertipTranslationPlugin from "./main";
import { element } from "./shared";

export type TranslationPluginSettings = FingertipConfig;
export const DEFAULT_SETTINGS: TranslationPluginSettings = FINGERTIP_DEFAULTS;

interface CardHandle {
  card: HTMLElement;
  body: HTMLElement;
}

function createCard(parent: HTMLElement, title: string, description: string): CardHandle {
  const doc = parent.ownerDocument;
  const card = element(doc, "section", "ft-card");
  const head = element(doc, "div", "ft-card-head");
  const titleEl = element(doc, "div", "ft-card-title", title);
  const descEl = element(doc, "p", "ft-card-desc", description);
  descEl.hidden = !description;
  head.append(titleEl, descEl);
  const body = element(doc, "div", "ft-card-body");
  card.append(head, body);
  parent.appendChild(card);
  return { card, body };
}

const TRIGGER_MODE_DESCRIPTIONS: Record<FingertipTriggerMode, string> = {
  ctrl: "按住 Ctrl 键并划选文本时立即查译，避免日常复制或编辑时误触。",
  auto: "直接划选文本后立即弹出翻译悬浮窗，无需额外按键。",
  icon: "划选文本后先在选区附近显示悬浮翻译图标，点击图标后再发起查译请求。",
};

const SENTENCE_ENGINE_DESCRIPTIONS: Record<FingertipSentenceEngine, string> = {
  auto: "自动模式：500 字内中英句优先走有道整句，超长段落或外语自动回退微软 / 腾讯。",
  youdao: "固定使用有道翻译（免费，国内直连）；请求失败时不自动回退其他引擎。",
  microsoft: "固定使用微软翻译（Bing 免费）；请求失败时不自动回退其他引擎。",
  tencent: "固定使用腾讯交互翻译（免费）；请求失败时不自动回退其他引擎。",
  google: "固定使用 Google 翻译（免费，国内通常需代理）；请求失败时不自动回退其他引擎。",
};

export class TranslationSettingTab extends PluginSettingTab {
  plugin: FingertipTranslationPlugin;

  constructor(app: App, plugin: FingertipTranslationPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    const doc = containerEl.ownerDocument;
    const root = element(doc, "div", "ft-settings");
    containerEl.appendChild(root);

    const statusHost = element(doc, "div", "ft-status-card");
    root.appendChild(statusHost);

    const lookupCard = createCard(root, "触发与查译", "选择划词触发方式、整句翻译源以及词典弹窗展示内容。");
    const ttsCard = createCard(root, "发音与朗读", "选择查词与句子朗读音源、口音、语速及神经音色。");

    const updateConfig = async (patch: Partial<FingertipConfig>) => {
      try {
        await this.plugin.saveSettings(patch);
      } catch (error) {
        new Notice(error instanceof Error ? error.message : String(error));
      } finally {
        render();
      }
    };

    const render = () => {
      const cfg = this.plugin.settings;
      const controlsDisabled = !cfg.enabled;

      statusHost.replaceChildren();
      new Setting(statusHost)
        .setName("启用划词查译")
        .setDesc("开启后，划选英文单词/短语查有道词典，划选句子或段落自动整句翻译。")
        .addToggle((t) =>
          t.setValue(cfg.enabled).onChange((value) => {
            void updateConfig({ enabled: value });
          }),
        );

      lookupCard.card.dataset.disabled = String(controlsDisabled);
      lookupCard.body.replaceChildren();

      new Setting(lookupCard.body)
        .setName("划词触发方式")
        .setDesc(TRIGGER_MODE_DESCRIPTIONS[cfg.triggerMode])
        .addDropdown((d) =>
          d
            .addOption("ctrl", "Ctrl + 划选（推荐）")
            .addOption("auto", "直接划选")
            .addOption("icon", "划选后点击图标")
            .setValue(cfg.triggerMode)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ triggerMode: value as FingertipTriggerMode });
            }),
        );

      new Setting(lookupCard.body)
        .setName("句子翻译源")
        .setDesc(SENTENCE_ENGINE_DESCRIPTIONS[cfg.sentenceEngine])
        .addDropdown((d) =>
          d
            .addOption("auto", "自动（有道优先，自动回退）")
            .addOption("youdao", "有道翻译（免费，国内直连）")
            .addOption("microsoft", "微软翻译（Bing 免费）")
            .addOption("tencent", "腾讯交互翻译（免费）")
            .addOption("google", "Google 翻译（免费，需代理）")
            .setValue(cfg.sentenceEngine)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ sentenceEngine: value as FingertipSentenceEngine });
            }),
        );

      new Setting(lookupCard.body)
        .setName("显示音标")
        .setDesc("是否在翻译结果中显示音标")
        .addToggle((t) =>
          t
            .setValue(cfg.showPhonetic)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ showPhonetic: value });
            }),
        );

      new Setting(lookupCard.body)
        .setName("音标显示模式")
        .setDesc("选择显示单个口音还是同时显示美式和英式音标")
        .addDropdown((d) =>
          d
            .addOption("both", "同时显示美式和英式")
            .addOption("single", "跟随发音口音设置")
            .setValue(cfg.phoneticMode)
            .setDisabled(controlsDisabled || !cfg.showPhonetic)
            .onChange((value) => {
              void updateConfig({ phoneticMode: value as FingertipPhoneticMode });
            }),
        );

      new Setting(lookupCard.body)
        .setName("显示单词类别")
        .setDesc("是否显示 CET4、CET6、TOEFL、考研等考试标签")
        .addToggle((t) =>
          t
            .setValue(cfg.showCategory)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ showCategory: value });
            }),
        );

      ttsCard.card.dataset.disabled = String(controlsDisabled);
      ttsCard.body.replaceChildren();

      new Setting(ttsCard.body)
        .setName("发音来源")
        .setDesc("智能模式：英文单词与短语秒播有道音频，长句和中文自动切换微软在线神经语音，离线兜底本机 TTS。")
        .addDropdown((d) =>
          d
            .addOption("youdao", "智能（单词有道 + 句子微软神经语音）")
            .addOption("bing", "微软在线神经语音（词句统一）")
            .addOption("browser", "本机系统 TTS（离线）")
            .setValue(cfg.ttsService)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ ttsService: value as FingertipTtsService });
            }),
        );

      new Setting(ttsCard.body)
        .setName("自动发音")
        .setDesc("单词或短语查词成功后自动播放发音，长句需手动点击朗读")
        .addToggle((t) =>
          t
            .setValue(cfg.autoPlayTTS)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ autoPlayTTS: value });
            }),
        );

      new Setting(ttsCard.body)
        .setName("发音口音")
        .setDesc("选择英文发音的默认口音（美式 / 英式）")
        .addDropdown((d) =>
          d
            .addOption("us", "美式英语 (US)")
            .addOption("uk", "英式英语 (UK)")
            .setValue(cfg.accent)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ accent: value as FingertipAccent });
            }),
        );

      new Setting(ttsCard.body)
        .setName("朗读语速")
        .setDesc("调整微软神经语音与本机 TTS 的朗读速度（有道单词音频为固定原速）")
        .addDropdown((d) =>
          d
            .addOption("-20%", "0.8x（较慢）")
            .addOption("-10%", "0.9x（偏慢）")
            .addOption("+0%", "1.0x（正常）")
            .addOption("+10%", "1.1x（偏快）")
            .addOption("+20%", "1.2x（较快）")
            .setValue(cfg.ttsRate)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ ttsRate: value as FingertipTtsRate });
            }),
        );

      const previewWin = doc.defaultView ?? undefined;
      const voiceGroup = element(doc, "div", "ft-sub-group");
      voiceGroup.hidden = cfg.ttsService === "browser";
      voiceGroup.append(element(doc, "div", "ft-sub-group-title", "微软神经语音音色"));

      const usRow = new Setting(voiceGroup)
        .setName("美式神经音色")
        .setDesc("用于美式英文朗读；选用「微软在线神经语音」时单词与句子均使用该音色")
        .addDropdown((d) =>
          d
            .addOption("en-US-AriaNeural", "Aria（女声 · 推荐）")
            .addOption("en-US-JennyNeural", "Jenny（女声 · 温和）")
            .addOption("en-US-GuyNeural", "Guy（男声 · 沉稳）")
            .setValue(cfg.bingVoiceEnUs)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ bingVoiceEnUs: value as FingertipBingVoiceEnUs });
            }),
        )
        .addButton((b) =>
          b
            .setButtonText("试听")
            .setDisabled(controlsDisabled)
            .onClick(() => {
              this.plugin.fingertip.playTTS(
                "Modular routing separates word lookups from sentence translation.",
                "us",
                previewWin,
              );
            }),
        );
      usRow.settingEl.classList.add("ft-control-combo");

      const ukRow = new Setting(voiceGroup)
        .setName("英式神经音色")
        .setDesc("用于英式英文朗读；选用「微软在线神经语音」时单词与句子均使用该音色")
        .addDropdown((d) =>
          d
            .addOption("en-GB-SoniaNeural", "Sonia（女声 · 推荐）")
            .addOption("en-GB-RyanNeural", "Ryan（男声 · 沉稳）")
            .setValue(cfg.bingVoiceEnGb)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ bingVoiceEnGb: value as FingertipBingVoiceEnGb });
            }),
        )
        .addButton((b) =>
          b
            .setButtonText("试听")
            .setDisabled(controlsDisabled)
            .onClick(() => {
              this.plugin.fingertip.playTTS(
                "Modular routing separates word lookups from sentence translation.",
                "uk",
                previewWin,
              );
            }),
        );
      ukRow.settingEl.classList.add("ft-control-combo");

      const zhRow = new Setting(voiceGroup)
        .setName("中文神经音色")
        .setDesc("用于中文及中英混写文本朗读")
        .addDropdown((d) =>
          d
            .addOption("zh-CN-XiaoxiaoNeural", "晓晓（女声 · 推荐）")
            .addOption("zh-CN-YunxiNeural", "云希（男声 · 自然）")
            .addOption("zh-CN-XiaoyiNeural", "晓伊（女声 · 活泼）")
            .addOption("zh-CN-YunyangNeural", "云扬（男声 · 播音）")
            .addOption("zh-CN-YunjianNeural", "云健（男声 · 沉稳）")
            .setValue(cfg.bingVoiceZh)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ bingVoiceZh: value as FingertipBingVoiceZh });
            }),
        )
        .addButton((b) =>
          b
            .setButtonText("试听")
            .setDisabled(controlsDisabled)
            .onClick(() => {
              this.plugin.fingertip.playTTS(
                "我明天有个 design review，需要把新的翻译路由方案讲清楚。",
                "us",
                previewWin,
              );
            }),
        );
      zhRow.settingEl.classList.add("ft-control-combo");

      ttsCard.body.append(voiceGroup);
    };

    render();
  }
}
