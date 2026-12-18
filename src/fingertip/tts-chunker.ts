import { hasCjk } from "./classifier";
import {
  FINGERTIP_DEFAULTS,
  type FingertipAccent,
  type FingertipBingVoiceEnGb,
  type FingertipBingVoiceEnUs,
  type FingertipBingVoiceZh,
  type FingertipTtsRate,
  type FingertipTtsService,
} from "./types";

export const BING_TTS_MAX_CHARS = 140;

export interface TtsTextChunk {
  text: string;
  start: number;
  end: number;
}

export interface TtsProgressEvent {
  phase: "start" | "progress" | "end";
  charIndex: number;
}

export interface BingTtsOptions {
  ttsService?: FingertipTtsService;
  bingVoiceEnUs?: FingertipBingVoiceEnUs;
  bingVoiceEnGb?: FingertipBingVoiceEnGb;
  bingVoiceZh?: FingertipBingVoiceZh;
  ttsRate?: FingertipTtsRate;
  preferYoudaoHyphenWord?: boolean;
  onLoadingChange?: (loading: boolean) => void;
  onProgress?: (event: TtsProgressEvent) => void;
}

/**
 * Escapes XML special characters before embedding text inside SSML.
 */
export function escapeSsml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Converts percentage rate strings ("-20%" .. "+20%") into Web Speech API multipliers (0.8 .. 1.2).
 */
export function rateToMultiplier(rate?: FingertipTtsRate): number {
  switch (rate) {
    case "-20%":
      return 0.8;
    case "-10%":
      return 0.9;
    case "+10%":
      return 1.1;
    case "+20%":
      return 1.2;
    default:
      return 1.0;
  }
}

/**
 * Splits long text on line breaks and natural punctuation boundaries into chunks safe for Bing /tfettts,
 * preserving each chunk's [start, end) character offsets in the original text.
 */
export function splitTextForBingTtsWithOffsets(text: string, maxChars = BING_TTS_MAX_CHARS): TtsTextChunk[] {
  const leadMatch = text.match(/^\s*/);
  const trailMatch = text.match(/\s*$/);
  const trimStart = leadMatch ? leadMatch[0].length : 0;
  const trimEnd = text.length - (trailMatch ? trailMatch[0].length : 0);
  if (trimStart >= trimEnd) return [];

  const trimmed = text.slice(trimStart, trimEnd);
  if (trimmed.length <= maxChars) {
    return [{ text: trimmed, start: trimStart, end: trimEnd }];
  }

  const chunks: TtsTextChunk[] = [];
  const pushHard = (segment: string, baseOffset: number) => {
    let localStart = 0;
    let localEnd = segment.length;
    while (localStart < localEnd && /\s/.test(segment[localStart]!)) localStart++;
    while (localEnd > localStart && /\s/.test(segment[localEnd - 1]!)) localEnd--;

    while (localEnd - localStart > maxChars) {
      const slice = segment.slice(localStart, localEnd);
      let cut = slice.lastIndexOf(" ", maxChars);
      if (cut < Math.floor(maxChars * 0.5)) {
        cut = maxChars;
      }
      let partEnd = localStart + cut;
      while (partEnd > localStart && /\s/.test(segment[partEnd - 1]!)) partEnd--;
      if (partEnd > localStart) {
        chunks.push({
          text: segment.slice(localStart, partEnd),
          start: baseOffset + localStart,
          end: baseOffset + partEnd,
        });
      }
      localStart = localStart + cut;
      while (localStart < localEnd && /\s/.test(segment[localStart]!)) localStart++;
    }
    if (localEnd > localStart) {
      chunks.push({
        text: segment.slice(localStart, localEnd),
        start: baseOffset + localStart,
        end: baseOffset + localEnd,
      });
    }
  };

  const lineRe = /[^\r\n]+/g;
  let lineMatch: RegExpExecArray | null;
  while ((lineMatch = lineRe.exec(text)) !== null) {
    const rawLine = lineMatch[0];
    const rawLineStart = lineMatch.index;
    let lStart = 0;
    let lEnd = rawLine.length;
    while (lStart < lEnd && /\s/.test(rawLine[lStart]!)) lStart++;
    while (lEnd > lStart && /\s/.test(rawLine[lEnd - 1]!)) lEnd--;
    if (lStart >= lEnd) continue;

    const line = rawLine.slice(lStart, lEnd);
    const lineAbsStart = rawLineStart + lStart;
    if (line.length <= maxChars) {
      chunks.push({ text: line, start: lineAbsStart, end: rawLineStart + lEnd });
      continue;
    }

    const pieceRe = /[^.!?。！？;；,，:：]+[.!?。！？;；,，:：]?/g;
    const rawPieces: Array<{ text: string; start: number; end: number }> = [];
    let pm: RegExpExecArray | null;
    while ((pm = pieceRe.exec(line)) !== null) {
      const rp = pm[0];
      let pStart = 0;
      let pEnd = rp.length;
      while (pStart < pEnd && /\s/.test(rp[pStart]!)) pStart++;
      while (pEnd > pStart && /\s/.test(rp[pEnd - 1]!)) pEnd--;
      if (pEnd > pStart) {
        rawPieces.push({
          text: rp.slice(pStart, pEnd),
          start: lineAbsStart + pm.index + pStart,
          end: lineAbsStart + pm.index + pEnd,
        });
      }
    }
    if (rawPieces.length === 0) {
      rawPieces.push({ text: line, start: lineAbsStart, end: rawLineStart + lEnd });
    }

    let current = "";
    let currentStart = 0;
    let currentEnd = 0;
    for (const piece of rawPieces) {
      if (piece.text.length > maxChars) {
        if (current) {
          chunks.push({ text: current, start: currentStart, end: currentEnd });
          current = "";
        }
        pushHard(piece.text, piece.start);
        continue;
      }
      const sep = current && /[A-Za-z0-9]$/.test(current) && /^[A-Za-z0-9]/.test(piece.text) ? " " : "";
      const candidate = current ? `${current}${sep}${piece.text}` : piece.text;
      if (candidate.length <= maxChars) {
        if (!current) {
          currentStart = piece.start;
        }
        current = candidate;
        currentEnd = piece.end;
      } else {
        chunks.push({ text: current, start: currentStart, end: currentEnd });
        current = piece.text;
        currentStart = piece.start;
        currentEnd = piece.end;
      }
    }
    if (current) {
      chunks.push({ text: current, start: currentStart, end: currentEnd });
    }
  }

  return chunks;
}

/**
 * Splits long text on line breaks and natural punctuation boundaries into chunks safe for Bing /tfettts.
 */
export function splitTextForBingTts(text: string, maxChars = BING_TTS_MAX_CHARS): string[] {
  return splitTextForBingTtsWithOffsets(text, maxChars).map((chunk) => chunk.text);
}

function getCharSpeakWeight(ch: string): number {
  if (/\s/.test(ch)) return 0.15;
  if (/[.!?。！？]/.test(ch)) return 3.2;
  if (/[,;:，；、：]/.test(ch)) return 2.0;
  if (/[0-9]/.test(ch)) return 1.8;
  if (/[\u3400-\u9fff\uf900-\ufaff]/.test(ch)) return 2.2;
  if (/[A-Za-z]/.test(ch)) return 1.0;
  return 0.4;
}

/**
 * Estimates the cumulative spoken character index within a TTS chunk given playback ratio in [0, 1],
 * aligning Latin/numeric words to word boundaries so words highlight cleanly as whole units.
 */
export function estimateCharIndexInChunk(chunkText: string, ratio: number): number {
  if (!chunkText || ratio <= 0) return 0;
  if (ratio >= 1) return chunkText.length;

  let totalWeight = 0;
  const weights = new Array<number>(chunkText.length);
  for (let i = 0; i < chunkText.length; i++) {
    const w = getCharSpeakWeight(chunkText[i]!);
    weights[i] = w;
    totalWeight += w;
  }
  if (totalWeight <= 0) return chunkText.length;

  const target = ratio * totalWeight;
  let cum = 0;
  let idx = chunkText.length;
  for (let i = 0; i < chunkText.length; i++) {
    cum += weights[i]!;
    if (cum >= target) {
      idx = i + 1;
      break;
    }
  }

  if (idx < chunkText.length && /[A-Za-z0-9]/.test(chunkText[idx - 1]!)) {
    while (idx < chunkText.length && /[A-Za-z0-9]/.test(chunkText[idx]!)) {
      idx++;
    }
    if (idx + 1 < chunkText.length && /['’-]/.test(chunkText[idx]!) && /[A-Za-z0-9]/.test(chunkText[idx + 1]!)) {
      idx++;
      while (idx < chunkText.length && /[A-Za-z0-9]/.test(chunkText[idx]!)) {
        idx++;
      }
    }
  }

  return Math.min(chunkText.length, idx);
}

/**
 * Resolves the Bing Neural TTS language tag and voice name for a text and accent.
 */
export function resolveBingVoice(
  text: string,
  accent: FingertipAccent = "us",
  options?: BingTtsOptions,
): { lang: string; voice: string } {
  if (hasCjk(text)) {
    return {
      lang: "zh-CN",
      voice: options?.bingVoiceZh ?? FINGERTIP_DEFAULTS.bingVoiceZh,
    };
  }
  if (accent === "uk") {
    return {
      lang: "en-GB",
      voice: options?.bingVoiceEnGb ?? FINGERTIP_DEFAULTS.bingVoiceEnGb,
    };
  }
  return {
    lang: "en-US",
    voice: options?.bingVoiceEnUs ?? FINGERTIP_DEFAULTS.bingVoiceEnUs,
  };
}
