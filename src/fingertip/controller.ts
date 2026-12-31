import { classifyLookupText, hasCjk } from "./classifier";
import { FingertipPopover } from "./popover";
import { translateSelection } from "./router";
import { FingertipTriggerIcon } from "./trigger-icon";
import { speakSmart, speakWithBrowser, stopAll, type TtsProgressEvent } from "./tts";
import type { FingertipAccent, FingertipConfig } from "./types";
import type { YoudaoMeaning, YoudaoPhonetics } from "./youdao";

export interface FingertipPopoverWeavePayload {
  originalText: string;
  text: string;
  meanings?: YoudaoMeaning[];
  phonetics?: YoudaoPhonetics;
}

export interface FingertipHost {
  isStopped(): boolean;
  getFingertipConfig(): FingertipConfig;
  renderPopoverWeaveActions?: (container: HTMLElement, doc: Document, payload: FingertipPopoverWeavePayload) => void;
}

interface DocumentListeners {
  mouseUp: (evt: MouseEvent) => void;
  mouseDown: (evt: MouseEvent) => void;
  keyDown: (evt: KeyboardEvent) => void;
}

/**
 * Coordinates multi-window selection lookup and TTS playback.
 */
export class FingertipController {
  popover = new FingertipPopover();
  triggerIcon = new FingertipTriggerIcon();
  private docs = new Map<Document, DocumentListeners>();
  private requestSeq = 0;
  private activeAbort: AbortController | null = null;
  private lastDictPhoneticWord: string | null = null;

  constructor(private host: FingertipHost) {}

  watchDocument(doc: Document): void {
    if (this.docs.has(doc)) return;

    const mouseUp = (evt: MouseEvent) => {
      this.handleMouseUp(doc, evt);
    };
    const mouseDown = (evt: MouseEvent) => {
      const target = evt.target as HTMLElement | null;
      if (evt.button !== 0 || !target?.closest?.(".fingertip-trigger-icon")) {
        this.triggerIcon.hide();
      }
    };
    const keyDown = (evt: KeyboardEvent) => {
      if (evt.key === "Escape") {
        this.requestSeq++;
        this.cancelActiveRequest();
        this.lastDictPhoneticWord = null;
        this.triggerIcon.hide();
        this.popover.hide();
      }
    };

    doc.addEventListener("mouseup", mouseUp);
    doc.addEventListener("mousedown", mouseDown);
    doc.addEventListener("keydown", keyDown);
    this.docs.set(doc, { mouseUp, mouseDown, keyDown });
  }

  unwatchDocument(doc: Document): void {
    const listeners = this.docs.get(doc);
    if (!listeners) return;
    doc.removeEventListener("mouseup", listeners.mouseUp);
    doc.removeEventListener("mousedown", listeners.mouseDown);
    doc.removeEventListener("keydown", listeners.keyDown);
    this.docs.delete(doc);
    if (this.triggerIcon.getElement()?.ownerDocument === doc) {
      this.triggerIcon.hide();
    }
    if (this.popover.getElement()?.ownerDocument === doc) {
      this.popover.hide();
    }
  }

  syncEnabled(): void {
    const cfg = this.host.getFingertipConfig();
    if (!cfg.enabled) {
      this.requestSeq++;
      this.cancelActiveRequest();
      this.lastDictPhoneticWord = null;
      this.triggerIcon.hide();
      this.popover.hide();
      stopAll();
    } else if (cfg.triggerMode !== "icon") {
      this.triggerIcon.hide();
    }
  }

  playTTS(
    word: string,
    accent?: FingertipAccent,
    targetWin?: Window,
    onLoadingChange?: (loading: boolean) => void,
    onProgress?: (event: TtsProgressEvent) => void,
  ): void {
    const cfg = this.host.getFingertipConfig();
    const resolvedAccent = accent ?? cfg.accent;
    if (cfg.ttsService === "browser") {
      speakWithBrowser(word, resolvedAccent, targetWin, cfg.ttsRate, onProgress);
    } else {
      speakSmart(word, resolvedAccent, targetWin, {
        ttsService: cfg.ttsService,
        bingVoiceEnUs: cfg.bingVoiceEnUs,
        bingVoiceEnGb: cfg.bingVoiceEnGb,
        bingVoiceZh: cfg.bingVoiceZh,
        ttsRate: cfg.ttsRate,
        preferYoudaoHyphenWord:
          this.lastDictPhoneticWord !== null && word.trim().toLowerCase() === this.lastDictPhoneticWord,
        onLoadingChange,
        onProgress,
      });
    }
  }

  dispose(): void {
    this.requestSeq++;
    this.cancelActiveRequest();
    this.lastDictPhoneticWord = null;
    for (const doc of [...this.docs.keys()]) {
      this.unwatchDocument(doc);
    }
    this.triggerIcon.hide();
    this.popover.hide();
    stopAll();
  }

  private cancelActiveRequest(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
  }

  private handleMouseUp(doc: Document, evt: MouseEvent): void {
    if (this.host.isStopped()) return;
    const cfg = this.host.getFingertipConfig();
    if (!cfg.enabled) return;
    if (evt.button !== 0) return;

    const target = evt.target as HTMLElement | null;
    if (
      target?.closest?.(".fingertip-translation-popover") ||
      target?.closest?.(".fingertip-trigger-icon")
    ) {
      return;
    }

    const win = doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
    const selection = win?.getSelection?.();
    const selectedText = selection?.toString().trim();
    if (!selectedText) {
      this.triggerIcon.hide();
      return;
    }

    if (cfg.triggerMode === "ctrl" && !evt.ctrlKey) {
      return;
    }

    if (!selection || selection.rangeCount === 0) {
      this.triggerIcon.hide();
      return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();

    if (cfg.triggerMode === "icon") {
      const pointer =
        evt.clientX > 0 || evt.clientY > 0 ? { x: evt.clientX, y: evt.clientY } : undefined;
      this.triggerIcon.show(
        doc,
        rect,
        () => {
          if (this.host.isStopped() || !this.host.getFingertipConfig().enabled) return;
          void this.translateAndShow(doc, selectedText, rect);
        },
        pointer,
      );
      return;
    }

    void this.translateAndShow(doc, selectedText, rect);
  }

  private async translateAndShow(doc: Document, text: string, rect: DOMRect): Promise<void> {
    this.triggerIcon.hide();
    const seq = ++this.requestSeq;
    this.cancelActiveRequest();
    this.lastDictPhoneticWord = null;
    const abortCtrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    this.activeAbort = abortCtrl;

    const initialCfg = this.host.getFingertipConfig();
    const initialMode = classifyLookupText(text);
    const speakLang = hasCjk(text) ? "zh-CN" : "en";
    const targetWin = doc.defaultView ?? undefined;
    const anchorX = rect.left + rect.width / 2;
    const anchorY = rect.top;

    this.popover.show(doc, {
      mode: initialMode,
      loading: true,
      text: "翻译中…",
      originalText: text,
      accent: initialCfg.accent,
      showPhonetic: false,
      phoneticMode: initialCfg.phoneticMode,
      showCategory: false,
      x: anchorX,
      y: anchorY,
      onPlayTTS: (word, accent, onLoadingChange, onProgress) =>
        onProgress
          ? this.playTTS(word, accent, targetWin, onLoadingChange, onProgress)
          : this.playTTS(word, accent, targetWin, onLoadingChange),
    });

    const result = await translateSelection(text, {
      sentenceEngine: initialCfg.sentenceEngine,
      signal: abortCtrl?.signal,
    });

    if (this.activeAbort === abortCtrl) {
      this.activeAbort = null;
    }

    const cfg = this.host.getFingertipConfig();
    if (seq !== this.requestSeq || result.cancelled || this.host.isStopped() || !cfg.enabled) {
      if (this.host.isStopped() || !cfg.enabled) {
        this.popover.hide();
      }
      return;
    }

    this.lastDictPhoneticWord =
      !result.error && result.mode === "word" && Boolean(result.phonetics?.us || result.phonetics?.uk)
        ? text.trim().toLowerCase()
        : null;

    this.popover.show(doc, {
      mode: result.mode,
      direction: result.direction,
      text: result.translation || result.error || "翻译失败",
      originalText: text,
      speakLang,
      accent: cfg.accent,
      showPhonetic: cfg.showPhonetic,
      phoneticMode: cfg.phoneticMode,
      showCategory: cfg.showCategory,
      hasError: Boolean(result.error),
      engineLabel: result.engineLabel,
      isFallback: Boolean(result.fallbackFrom),
      x: anchorX,
      y: anchorY,
      meanings: result.meanings,
      phonetics: result.phonetics,
      categories: result.categories,
      phoneticSource: result.phoneticSource,
      onPlayTTS: (word, accent, onLoadingChange, onProgress) =>
        onProgress
          ? this.playTTS(word, accent, targetWin, onLoadingChange, onProgress)
          : this.playTTS(word, accent, targetWin, onLoadingChange),
      renderWeaveActions:
        !result.error && this.host.renderPopoverWeaveActions
          ? (container, targetDoc) =>
              this.host.renderPopoverWeaveActions?.(container, targetDoc, {
                originalText: text,
                text: result.translation || "",
                meanings: result.meanings,
                phonetics: result.phonetics,
              })
          : undefined,
    });

    if (cfg.autoPlayTTS && !result.error && result.mode === "word") {
      this.playTTS(text, cfg.accent, targetWin);
    }
  }
}
