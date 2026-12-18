import { requestUrl } from "obsidian";
import { defaultClock } from "../shared";
import { BING_EDGE_UA, getBingSession } from "./bing-session";
import { classifyLookupText, hasCjk } from "./classifier";
import { fetchEdgeTtsAudio } from "./edge-tts";
import {
  BING_TTS_MAX_CHARS,
  escapeSsml,
  estimateCharIndexInChunk,
  rateToMultiplier,
  resolveBingVoice,
  splitTextForBingTts,
  splitTextForBingTtsWithOffsets,
  type BingTtsOptions,
  type TtsProgressEvent,
  type TtsTextChunk,
} from "./tts-chunker";
import { normalizeForTts, shouldBypassYoudaoWord } from "./tts-normalizer";
import {
  FINGERTIP_DEFAULTS,
  type FingertipAccent,
  type FingertipTtsRate,
} from "./types";

export {
  escapeSsml,
  estimateCharIndexInChunk,
  rateToMultiplier,
  resolveBingVoice,
  splitTextForBingTts,
  splitTextForBingTtsWithOffsets,
  type BingTtsOptions,
  type TtsProgressEvent,
  type TtsTextChunk,
};

let currentAudio: HTMLAudioElement | null = null;
let currentObjectUrl: string | null = null;
let lastSpeechWin: Window | undefined;
let playbackSeq = 0;
let activeLoadingDone: (() => void) | null = null;
let activeProgressDone: (() => void) | null = null;
let activeTickerStop: (() => void) | null = null;

function clearLoadingState(): void {
  const done = activeLoadingDone;
  activeLoadingDone = null;
  done?.();
}

function clearProgressState(): void {
  const stopTicker = activeTickerStop;
  activeTickerStop = null;
  stopTicker?.();
  const done = activeProgressDone;
  activeProgressDone = null;
  done?.();
}

interface ProgressController {
  emitStart: () => void;
  emitProgress: (charIndex: number) => void;
  finish: () => void;
}

function beginProgressState(onProgress?: (event: TtsProgressEvent) => void): ProgressController {
  clearProgressState();
  if (!onProgress) {
    return {
      emitStart: () => {},
      emitProgress: () => {},
      finish: () => {},
    };
  }
  let active = true;
  let started = false;
  const finish = () => {
    if (!active) return;
    active = false;
    if (activeProgressDone === finish) {
      activeProgressDone = null;
    }
    const stopTicker = activeTickerStop;
    activeTickerStop = null;
    stopTicker?.();
    onProgress({ phase: "end", charIndex: 0 });
  };
  activeProgressDone = finish;
  return {
    emitStart: () => {
      if (!active || started) return;
      started = true;
      onProgress({ phase: "start", charIndex: 0 });
    },
    emitProgress: (charIndex: number) => {
      if (!active) return;
      if (!started) {
        started = true;
        onProgress({ phase: "start", charIndex: 0 });
      }
      onProgress({ phase: "progress", charIndex });
    },
    finish,
  };
}

function beginLoadingState(onLoadingChange?: (loading: boolean) => void): () => void {
  clearLoadingState();
  if (!onLoadingChange) return () => {};
  let active = true;
  const finish = () => {
    if (!active) return;
    active = false;
    if (activeLoadingDone === finish) {
      activeLoadingDone = null;
    }
    onLoadingChange(false);
  };
  activeLoadingDone = finish;
  onLoadingChange(true);
  return finish;
}

type BrowserWindow = NonNullable<Document["defaultView"]>;

function resolveWin(targetWin?: Window): BrowserWindow | undefined {
  if (targetWin) return targetWin as BrowserWindow;
  return typeof window !== "undefined" ? window : undefined;
}

function revokeCurrentUrl(targetWin?: Window): void {
  if (!currentObjectUrl) return;
  const urlToRevoke = currentObjectUrl;
  currentObjectUrl = null;
  const urlApi = resolveWin(targetWin)?.URL ?? (typeof URL !== "undefined" ? URL : undefined);
  try {
    urlApi?.revokeObjectURL?.(urlToRevoke);
  } catch {
    // Ignore revoke errors in test or closed-window contexts.
  }
}

const BING_MALE_VOICES = new Set<string>([
  "en-US-GuyNeural",
  "en-GB-RyanNeural",
  "zh-CN-YunxiNeural",
  "zh-CN-YunyangNeural",
  "zh-CN-YunjianNeural",
]);

/**
 * Fetches MP3 audio bytes from Bing Translator's neural TTS endpoint with 401 session refresh and transient retry.
 */
export async function fetchBingTtsAudio(
  chunk: string,
  params: { lang: string; voice: string; rate: FingertipTtsRate },
): Promise<ArrayBuffer> {
  const gender = BING_MALE_VOICES.has(params.voice) ? "Male" : "Female";
  const once = async (forceRefresh: boolean, retryOn5xx: boolean): Promise<ArrayBuffer> => {
    const session = await getBingSession(forceRefresh);
    const ssml = `<speak version='1.0' xml:lang='${params.lang}'><voice xml:lang='${params.lang}' xml:gender='${gender}' name='${params.voice}'><prosody rate='${params.rate}'>${escapeSsml(chunk)}</prosody></voice></speak>`;
    const body = new URLSearchParams({
      ssml,
      token: session.token,
      key: session.key,
    }).toString();

    const url = `https://${session.host}/tfettts?isVertical=1&IG=${encodeURIComponent(session.ig)}&IID=${encodeURIComponent(session.iid)}`;
    const res = await requestUrl({
      url,
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": BING_EDGE_UA,
        Referer: `https://${session.host}/translator`,
      },
      body,
      throw: false,
    });

    if (res.status === 401 && !forceRefresh) {
      return once(true, retryOn5xx);
    }
    if ((res.status === 500 || res.status === 502 || res.status === 503) && retryOn5xx) {
      await new Promise<void>((resolve) => {
        defaultClock.set(resolve, 350);
      });
      return once(forceRefresh, false);
    }
    if (res.status !== 200 || !res.arrayBuffer || res.arrayBuffer.byteLength === 0) {
      throw new Error(`Bing TTS failed: HTTP ${res.status}`);
    }
    return res.arrayBuffer;
  };

  return once(false, true);
}

/**
 * Builds the Youdao pronunciation audio URL for a given word and accent.
 */
export function getYoudaoAudioUrl(word: string, accent: FingertipAccent = "us"): string {
  const typeCode = accent === "us" ? 0 : 1;
  return `https://dict.youdao.com/dictvoice?type=${typeCode}&audio=${encodeURIComponent(word)}`;
}

/**
 * Speaks text using the browser Web Speech API when available.
 */
export function speakWithBrowser(
  text: string,
  accent: FingertipAccent = "us",
  targetWin?: Window,
  rate?: FingertipTtsRate,
  onProgress?: (event: TtsProgressEvent) => void,
): void {
  stopSpeech(targetWin);
  stopAudio();

  const win = resolveWin(targetWin);
  const synthesis = win?.speechSynthesis;
  const Utterance =
    win?.SpeechSynthesisUtterance ??
    (typeof SpeechSynthesisUtterance !== "undefined" ? SpeechSynthesisUtterance : undefined);
  if (!synthesis || !Utterance) {
    return;
  }

  lastSpeechWin = win;
  const normalized = normalizeForTts(text);
  const spokenText = normalized.spokenText;
  if (!spokenText) {
    return;
  }

  const progress = beginProgressState(onProgress);
  const utterance = new Utterance(spokenText);
  utterance.lang = hasCjk(spokenText) ? "zh-CN" : accent === "uk" ? "en-GB" : "en-US";
  utterance.rate = rate ? rateToMultiplier(rate) : 0.9;
  utterance.pitch = 1;
  if (onProgress) {
    utterance.onstart = () => progress.emitStart();
    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      const charIndex = typeof event.charIndex === "number" ? event.charIndex : 0;
      const charLength = typeof event.charLength === "number" && event.charLength > 0 ? event.charLength : 1;
      const spokenEnd = Math.min(spokenText.length, charIndex + charLength);
      progress.emitProgress(normalized.mapSpokenIndexToRaw(spokenEnd));
    };
    utterance.onend = () => progress.finish();
    utterance.onerror = () => progress.finish();
  }
  synthesis.speak(utterance);
}

/**
 * Plays an Audio element with a given src and resolves when playback ends or rejects on error.
 */
function playAudioSource(
  AudioCtor: typeof Audio,
  src: string,
  seq: number,
  onStarted?: () => void,
  win?: Window,
  onAudioProgress?: (ratio: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (seq !== playbackSeq) {
      resolve();
      return;
    }
    const audio = new AudioCtor();
    audio.src = src;
    currentAudio = audio;

    let settled = false;
    let tickerStarted = false;
    let rafId: number | null = null;
    let intervalId: number | null = null;

    const stopTicker = () => {
      if (rafId !== null) {
        win?.cancelAnimationFrame?.(rafId);
        rafId = null;
      }
      if (intervalId !== null) {
        (win ?? window).clearInterval(intervalId);
        intervalId = null;
      }
      if (activeTickerStop === stopTicker) {
        activeTickerStop = null;
      }
    };

    const tick = () => {
      if (settled || seq !== playbackSeq || currentAudio !== audio) {
        stopTicker();
        return;
      }
      const duration = audio.duration;
      if (Number.isFinite(duration) && duration > 0) {
        const ratio = Math.min(1, Math.max(0, audio.currentTime / duration));
        onAudioProgress?.(ratio);
      }
      if (typeof win?.requestAnimationFrame === "function") {
        rafId = win.requestAnimationFrame(tick);
      }
    };

    const startTicker = () => {
      if (tickerStarted || !onAudioProgress || settled || seq !== playbackSeq) return;
      tickerStarted = true;
      activeTickerStop = stopTicker;
      if (typeof win?.requestAnimationFrame === "function") {
        rafId = win.requestAnimationFrame(tick);
      } else {
        intervalId = (win ?? window).setInterval(tick, 50);
      }
    };

    const handleStarted = () => {
      onStarted?.();
      startTicker();
    };

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      stopTicker();
      audio.onplaying = null;
      audio.onended = null;
      audio.onerror = null;
      if (currentAudio === audio) {
        currentAudio = null;
      }
      if (err) reject(err instanceof Error ? err : new Error(typeof err === "string" ? err : "Audio playback error"));
      else resolve();
    };

    audio.onplaying = handleStarted;
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error("Audio playback error"));

    try {
      Promise.resolve(audio.play()).then(handleStarted, finish);
    } catch (err) {
      finish(err);
    }
  });
}

async function fetchMicrosoftNeuralTtsAudio(
  chunk: string,
  params: { lang: string; voice: string; rate: FingertipTtsRate },
): Promise<ArrayBuffer> {
  try {
    return await fetchEdgeTtsAudio(chunk, params);
  } catch {
    return fetchBingTtsAudio(chunk, params);
  }
}

/**
 * Synthesizes and plays text sequentially using Bing Neural TTS, falling back to browser TTS if unavailable.
 */
export async function speakWithBingNeural(
  text: string,
  accent: FingertipAccent = "us",
  targetWin?: Window,
  options?: BingTtsOptions,
): Promise<boolean> {
  stopAudio();
  stopSpeech(targetWin);
  const seq = ++playbackSeq;

  const win = resolveWin(targetWin);
  const AudioCtor = win?.Audio ?? (typeof Audio !== "undefined" ? Audio : undefined);
  const BlobCtor = win?.Blob ?? (typeof Blob !== "undefined" ? Blob : undefined);
  const urlApi = win?.URL ?? (typeof URL !== "undefined" ? URL : undefined);

  if (!AudioCtor || !BlobCtor || typeof urlApi?.createObjectURL !== "function") {
    speakWithBrowser(text, accent, targetWin, options?.ttsRate, options?.onProgress);
    return false;
  }

  const rawChunks = splitTextForBingTtsWithOffsets(text);
  if (rawChunks.length === 0) return false;

  interface SynthesisChunk {
    spokenText: string;
    rawStart: number;
    rawEnd: number;
    mapLocalToRaw: (localSpokenIdx: number) => number;
  }

  const chunks: SynthesisChunk[] = [];
  for (const rawChunk of rawChunks) {
    const norm = normalizeForTts(rawChunk.text);
    if (!norm.spokenText) continue;
    if (norm.spokenText.length <= BING_TTS_MAX_CHARS) {
      chunks.push({
        spokenText: norm.spokenText,
        rawStart: rawChunk.start,
        rawEnd: rawChunk.end,
        mapLocalToRaw: (idx) => Math.min(rawChunk.end, rawChunk.start + norm.mapSpokenIndexToRaw(idx)),
      });
    } else {
      const subChunks = splitTextForBingTtsWithOffsets(norm.spokenText, BING_TTS_MAX_CHARS);
      for (const sub of subChunks) {
        const subRawStart = Math.min(rawChunk.end, rawChunk.start + norm.mapSpokenIndexToRaw(sub.start));
        const subRawEnd = Math.min(rawChunk.end, rawChunk.start + norm.mapSpokenIndexToRaw(sub.end));
        chunks.push({
          spokenText: sub.text,
          rawStart: subRawStart,
          rawEnd: subRawEnd,
          mapLocalToRaw: (idx) => Math.min(rawChunk.end, rawChunk.start + norm.mapSpokenIndexToRaw(sub.start + idx)),
        });
      }
    }
  }
  if (chunks.length === 0) return false;

  const { lang, voice } = resolveBingVoice(text, accent, options);
  const rate = options?.ttsRate ?? FINGERTIP_DEFAULTS.ttsRate;
  const finishLoading = beginLoadingState(options?.onLoadingChange);
  const progress = beginProgressState(options?.onProgress);
  let fellBackToBrowser = false;

  try {
    for (let i = 0; i < chunks.length; i++) {
      if (seq !== playbackSeq) return false;
      const chunk = chunks[i];
      if (!chunk) continue;
      try {
        const buffer = await fetchMicrosoftNeuralTtsAudio(chunk.spokenText, { lang, voice, rate });
        if (seq !== playbackSeq) return false;

        const blob = new BlobCtor([buffer], { type: "audio/mpeg" });
        const objectUrl = urlApi.createObjectURL(blob);
        currentObjectUrl = objectUrl;

        try {
          await playAudioSource(
            AudioCtor,
            objectUrl,
            seq,
            () => {
              finishLoading();
              progress.emitStart();
              if (i === 0) {
                progress.emitProgress(chunk.rawStart);
              }
            },
            win,
            options?.onProgress
              ? (ratio) => {
                  const localIdx = estimateCharIndexInChunk(chunk.spokenText, ratio);
                  progress.emitProgress(Math.min(chunk.rawEnd, chunk.mapLocalToRaw(localIdx)));
                }
              : undefined,
          );
          if (seq === playbackSeq) {
            progress.emitProgress(chunk.rawEnd);
          }
        } finally {
          if (currentObjectUrl === objectUrl) {
            revokeCurrentUrl(targetWin);
          } else {
            try {
              urlApi.revokeObjectURL?.(objectUrl);
            } catch {
              // Ignore cleanup errors.
            }
          }
        }
      } catch {
        finishLoading();
        if (seq !== playbackSeq) return false;
        if (i === 0) {
          progress.finish();
          fellBackToBrowser = true;
          speakWithBrowser(text, accent, targetWin, options?.ttsRate, options?.onProgress);
        }
        return false;
      }
    }

    return seq === playbackSeq;
  } finally {
    finishLoading();
    if (!fellBackToBrowser) {
      progress.finish();
    }
  }
}

/**
 * Plays word pronunciation via Youdao audio and sentence/CJK via Bing Neural TTS, with browser TTS fallback.
 */
export function speakSmart(
  word: string,
  accent: FingertipAccent = "us",
  targetWin?: Window,
  options?: BingTtsOptions,
): void {
  const service = options?.ttsService ?? "youdao";
  if (service === "browser") {
    speakWithBrowser(word, accent, targetWin, options?.ttsRate, options?.onProgress);
    return;
  }
  if (service === "bing") {
    void speakWithBingNeural(word, accent, targetWin, options);
    return;
  }

  const trimmed = word.trim();
  const useYoudaoWord =
    !hasCjk(trimmed) &&
    classifyLookupText(trimmed) === "word" &&
    trimmed.length <= 36 &&
    !shouldBypassYoudaoWord(trimmed, {
      preferYoudaoHyphenWord: options?.preferYoudaoHyphenWord,
    });
  if (!useYoudaoWord) {
    void speakWithBingNeural(word, accent, targetWin, options);
    return;
  }

  stopAudio();
  stopSpeech(targetWin);
  const seq = ++playbackSeq;

  const AudioCtor = resolveWin(targetWin)?.Audio ?? (typeof Audio !== "undefined" ? Audio : undefined);
  if (!AudioCtor) {
    speakWithBrowser(word, accent, targetWin, options?.ttsRate, options?.onProgress);
    return;
  }

  const finishLoading = beginLoadingState(options?.onLoadingChange);
  const audio = new AudioCtor();
  audio.src = getYoudaoAudioUrl(trimmed, accent);
  currentAudio = audio;

  const fallback = () => {
    if (seq !== playbackSeq || currentAudio !== audio) {
      finishLoading();
      return;
    }
    currentAudio = null;
    void speakWithBingNeural(trimmed, accent, targetWin, options);
  };

  audio.onplaying = () => finishLoading();
  audio.onended = () => {
    finishLoading();
    if (currentAudio === audio) {
      currentAudio = null;
    }
  };
  audio.onerror = fallback;

  try {
    Promise.resolve(audio.play()).then(() => finishLoading(), fallback);
  } catch {
    fallback();
  }
}

/**
 * Cancels Web Speech API playback on the target or last active window.
 */
export function stopSpeech(targetWin?: Window): void {
  clearProgressState();
  const targets = new Set<Window>();
  const resolved = resolveWin(targetWin);
  if (resolved) targets.add(resolved);
  if (lastSpeechWin) targets.add(lastSpeechWin);
  for (const win of targets) {
    try {
      win.speechSynthesis?.cancel();
    } catch {
      // Ignore closed/cross-window errors.
    }
  }
  if (!targetWin || targetWin === lastSpeechWin) {
    lastSpeechWin = undefined;
  }
}

/**
 * Stops the active HTMLAudioElement and cancels any pending sequential neural TTS queue.
 */
export function stopAudio(): void {
  playbackSeq++;
  clearLoadingState();
  clearProgressState();
  if (currentAudio) {
    const audio = currentAudio;
    currentAudio = null;
    audio.onplaying = null;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // Ignore media element state errors in detached environments.
    }
  }
  revokeCurrentUrl();
}

/**
 * Stops all active audio and speech synthesis playback.
 */
export function stopAll(targetWin?: Window): void {
  stopAudio();
  stopSpeech(targetWin);
}

/**
 * Reports whether an audio element is currently playing.
 */
export function isPlaying(): boolean {
  return currentAudio !== null && !currentAudio.paused;
}
