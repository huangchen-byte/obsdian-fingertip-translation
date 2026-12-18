import {
  YOUDAO_SENTENCE_MAX_CHUNK,
  classifyLookupText,
  detectDirection,
  expandCompoundIdentifierForTranslation,
  hasCjk,
  isYoudaoSentenceEligible,
  type LookupKind,
  type TranslationDirection,
} from "./classifier";
import {
  SentenceEngineError,
  translateGoogle,
  translateMicrosoft,
  translateMyMemory,
  translateTencent,
  translateYoudaoSentence,
  type SentenceTranslationResult,
} from "./sentence-engines";
import { FINGERTIP_MAX_SENTENCE_LENGTH, type FingertipSentenceEngine } from "./types";
import { translateYoudao, type YoudaoMeaning, type YoudaoPhonetics } from "./youdao";

export interface FingertipLookupResult {
  mode: LookupKind;
  translation: string;
  direction?: TranslationDirection;
  engineLabel?: string;
  fallbackFrom?: string;
  meanings?: YoudaoMeaning[];
  phonetics?: YoudaoPhonetics;
  categories?: string[];
  phoneticSource?: "plus" | "webpage";
  error?: string;
  cancelled?: boolean;
}

export interface TranslateSelectionOptions {
  sentenceEngine: FingertipSentenceEngine;
  signal?: AbortSignal;
}

function isCancelled(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof SentenceEngineError && err.code === "CANCEL";
}

function formatEngineError(err: unknown, engine: FingertipSentenceEngine): string {
  if (err instanceof SentenceEngineError) {
    if (err.userFacing) {
      return err.message;
    }
    const name = err.serviceName || "翻译服务";
    if (err.code === "TIMEOUT") {
      return `${name}请求超时，可在设置中切换句子翻译源`;
    }
    if (err.code === "NETWORK") {
      return `网络连不上${name}，请检查网络或切换句子翻译源`;
    }
    if (err.code === "BAD_RESPONSE") {
      return `${name}返回了无法识别的结果，可在设置中切换句子翻译源`;
    }
    if (err.code === "HTTP") {
      if (err.status === 429) return `${name}请求过于频繁，请稍后再试或切换翻译源`;
      if (err.status === 401 || err.status === 403) return `${name}拒绝了本次请求，请切换翻译源`;
      return `${name}请求失败（HTTP ${err.status ?? "未知"}）`;
    }
  }
  return engine === "google"
    ? "Google 翻译连接失败（国内环境可能需要代理），可在设置中切换为自动或腾讯翻译"
    : "句子翻译失败，请稍后重试或切换句子翻译源";
}

async function runFreeChain(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  let triedYoudao = false;
  if (isYoudaoSentenceEligible(text) && text.length <= YOUDAO_SENTENCE_MAX_CHUNK) {
    triedYoudao = true;
    try {
      return await translateYoudaoSentence(text, direction, signal);
    } catch (ydErr) {
      if (isCancelled(ydErr, signal)) throw ydErr;
    }
  }

  try {
    const msRes = await translateMicrosoft(text, direction, signal);
    if (direction === "zh2en" && hasCjk(msRes.translation)) {
      if (!triedYoudao && isYoudaoSentenceEligible(text)) {
        try {
          return await translateYoudaoSentence(text, direction, signal);
        } catch (ydErr) {
          if (isCancelled(ydErr, signal)) throw ydErr;
        }
      }
      try {
        return await translateTencent(text, direction, signal);
      } catch (txErr) {
        if (isCancelled(txErr, signal)) throw txErr;
      }
    }
    return msRes;
  } catch (msErr) {
    if (isCancelled(msErr, signal)) throw msErr;
    try {
      return await translateTencent(text, direction, signal);
    } catch (txErr) {
      if (isCancelled(txErr, signal)) throw txErr;
      if (isYoudaoSentenceEligible(text) && text.length <= 450) {
        try {
          return await translateMyMemory(text, direction, signal);
        } catch (mmErr) {
          if (isCancelled(mmErr, signal)) throw mmErr;
        }
      }
      throw txErr;
    }
  }
}

async function runSentenceRoute(
  text: string,
  options: TranslateSelectionOptions,
): Promise<FingertipLookupResult> {
  const direction = detectDirection(text);
  const { sentenceEngine, signal } = options;

  try {
    if (sentenceEngine === "auto") {
      const res = await runFreeChain(text, direction, signal);
      return {
        mode: "sentence",
        translation: res.translation,
        direction: res.direction,
        engineLabel: res.engineLabel,
      };
    }

    let res: SentenceTranslationResult;
    if (sentenceEngine === "youdao") {
      res = await translateYoudaoSentence(text, direction, signal);
    } else if (sentenceEngine === "microsoft") {
      res = await translateMicrosoft(text, direction, signal);
    } else if (sentenceEngine === "tencent") {
      res = await translateTencent(text, direction, signal);
    } else {
      res = await translateGoogle(text, direction, signal);
    }

    return {
      mode: "sentence",
      translation: res.translation,
      direction: res.direction,
      engineLabel: res.engineLabel,
    };
  } catch (err) {
    if (isCancelled(err, signal)) {
      return { mode: "sentence", translation: "", cancelled: true };
    }
    return {
      mode: "sentence",
      translation: "",
      direction,
      error: formatEngineError(err, sentenceEngine),
    };
  }
}

/**
 * Routes selected text between Youdao word lookup and full-sentence translation with fallbacks.
 */
export async function translateSelection(
  text: string,
  options: TranslateSelectionOptions,
): Promise<FingertipLookupResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { mode: "word", translation: "", error: "翻译内容不能为空" };
  }
  if (trimmed.length > FINGERTIP_MAX_SENTENCE_LENGTH) {
    return {
      mode: "sentence",
      translation: "",
      error: `选中文本过长（最多支持 ${FINGERTIP_MAX_SENTENCE_LENGTH} 字符）`,
    };
  }

  const kind = classifyLookupText(trimmed);
  if (kind === "word") {
    const youdao = await translateYoudao(trimmed);
    if (options.signal?.aborted) {
      return { mode: "word", translation: "", cancelled: true };
    }
    if (!youdao.error && youdao.translation) {
      return {
        mode: "word",
        translation: youdao.translation,
        direction: "en2zh",
        engineLabel: "有道词典",
        meanings: youdao.meanings,
        phonetics: youdao.phonetics,
        categories: youdao.categories,
        phoneticSource: youdao.source,
      };
    }
  }

  const expanded = expandCompoundIdentifierForTranslation(trimmed);
  return await runSentenceRoute(expanded ?? trimmed, options);
}
