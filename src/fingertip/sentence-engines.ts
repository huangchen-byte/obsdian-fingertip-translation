import { isRecord } from "../shared";
import { BING_EDGE_UA, getBingSession, parseBingAuth, resetBingSessionCache, type BingSession } from "./bing-session";
import type { TranslationDirection } from "./classifier";
import { SentenceEngineError, parseJsonResponse, requestWithTimeout, type EngineErrorCode } from "./engine-http";
import type { FingertipSentenceEngine } from "./types";

export { BING_EDGE_UA, SentenceEngineError, getBingSession, parseBingAuth, resetBingSessionCache };
export type { BingSession, EngineErrorCode };

const FREE_TIMEOUT_MS = 8000;
const YOUDAO_JSONAPI_ENDPOINT = "https://dict.youdao.com/jsonapi_s";
const EDGE_TRANSLATE_ENDPOINT = "https://edge.microsoft.com/translate/translatetext";
const MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get";
const GOOGLE_ENDPOINT = "https://translate.googleapis.com/translate_a/single";
const GOOGLE_CLIENTS5_ENDPOINT = "https://clients5.google.com/translate_a/t";
const TENCENT_ENDPOINT = "https://transmart.qq.com/api/imt";
const YOUDAO_CHUNK_LIMIT = 480;

const EDGE_UA = BING_EDGE_UA;
const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const TENCENT_CLIENT_KEY = `browser-chrome-130.0.0-Windows_10-${Math.random().toString(36).slice(2, 10)}-${Date.now()}`;

export interface SentenceTranslationResult {
  translation: string;
  direction: TranslationDirection;
  engineId: Exclude<FingertipSentenceEngine, "auto"> | "mymemory";
  engineLabel: string;
}

function parseMicrosoftBody(json: unknown): string {
  if (isRecord(json) && typeof json.statusCode === "number" && json.statusCode !== 200) {
    const mappedStatus = json.statusCode === 205 ? 401 : json.statusCode;
    throw new SentenceEngineError("HTTP", `微软翻译拒绝请求（${json.statusCode}）`, {
      status: mappedStatus,
      bingStatus: json.statusCode,
      serviceName: "微软翻译",
    });
  }

  if (!Array.isArray(json) || json.length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "微软翻译返回了无法识别的结果", { serviceName: "微软翻译" });
  }
  const first: unknown = json[0];
  if (!isRecord(first) || !Array.isArray(first.translations) || first.translations.length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "微软翻译返回了无法识别的结果", { serviceName: "微软翻译" });
  }
  const trans: unknown = first.translations[0];
  if (!isRecord(trans) || typeof trans.text !== "string" || !trans.text.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "微软翻译返回了空译文", { serviceName: "微软翻译" });
  }
  return trans.text;
}

async function translateMicrosoftEdge(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<string> {
  const from = direction === "zh2en" ? "zh-CHS" : "";
  const to = direction === "zh2en" ? "en" : "zh-CHS";
  const url = `${EDGE_TRANSLATE_ENDPOINT}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const res = await requestWithTimeout(
    {
      url,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": EDGE_UA,
      },
      body: JSON.stringify([text]),
    },
    { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "微软翻译" },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `微软翻译请求失败（HTTP ${res.status}）`, {
      status: res.status,
      serviceName: "微软翻译",
    });
  }

  return parseMicrosoftBody(parseJsonResponse(res, "微软翻译"));
}

/**
 * Translates text using Microsoft Edge direct translate endpoint with Bing web translator fallback.
 */
export async function translateMicrosoft(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  try {
    const edgeTranslation = await translateMicrosoftEdge(text, direction, signal);
    return { translation: edgeTranslation, direction, engineId: "microsoft", engineLabel: "微软翻译" };
  } catch (edgeErr) {
    if (signal?.aborted || (edgeErr instanceof SentenceEngineError && edgeErr.code === "CANCEL")) {
      throw edgeErr;
    }
  }

  const once = async (forceRefresh: boolean): Promise<string> => {
    const session = await getBingSession(forceRefresh, signal);
    const fromLang = direction === "zh2en" ? "zh-Hans" : "auto-detect";
    const toLang = direction === "zh2en" ? "en" : "zh-Hans";
    const form = new URLSearchParams({
      fromLang,
      text,
      to: toLang,
      token: session.token,
      key: session.key,
    });

    const url = `https://${session.host}/ttranslatev3?isVertical=1&IG=${encodeURIComponent(session.ig)}&IID=${encodeURIComponent(session.iid)}`;
    const res = await requestWithTimeout(
      {
        url,
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": EDGE_UA,
          Referer: `https://${session.host}/translator`,
        },
        body: form.toString(),
      },
      { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "微软翻译" },
    );

    if (res.status < 200 || res.status >= 300) {
      throw new SentenceEngineError("HTTP", `微软翻译请求失败（HTTP ${res.status}）`, {
        status: res.status,
        serviceName: "微软翻译",
      });
    }

    return parseMicrosoftBody(parseJsonResponse(res, "微软翻译"));
  };

  try {
    const translation = await once(false);
    return { translation, direction, engineId: "microsoft", engineLabel: "微软翻译" };
  } catch (err) {
    if (err instanceof SentenceEngineError && (err.bingStatus === 205 || err.status === 401)) {
      const translation = await once(true);
      return { translation, direction, engineId: "microsoft", engineLabel: "微软翻译" };
    }
    throw err;
  }
}

/**
 * Translates short Chinese/English text using MyMemory free GET API as a final fallback.
 */
export async function translateMyMemory(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  const langpair = direction === "zh2en" ? "zh-CN|en" : "en|zh-CN";
  const query = new URLSearchParams({
    q: text,
    langpair,
  });
  const res = await requestWithTimeout(
    {
      url: `${MYMEMORY_ENDPOINT}?${query.toString()}`,
      method: "GET",
      headers: {
        "User-Agent": CHROME_UA,
        Accept: "application/json",
      },
    },
    { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "MyMemory" },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `MyMemory 请求失败（HTTP ${res.status}）`, {
      status: res.status,
      serviceName: "MyMemory",
    });
  }

  const json = parseJsonResponse(res, "MyMemory");
  if (
    !isRecord(json) ||
    json.quotaFinished === true ||
    Number(json.responseStatus) !== 200 ||
    !isRecord(json.responseData) ||
    typeof json.responseData.translatedText !== "string" ||
    !json.responseData.translatedText.trim()
  ) {
    throw new SentenceEngineError("BAD_RESPONSE", "MyMemory 返回了无法识别的结果", { serviceName: "MyMemory" });
  }

  return {
    translation: json.responseData.translatedText.trim(),
    direction,
    engineId: "mymemory",
    engineLabel: "MyMemory",
  };
}

/**
 * Translates text using Tencent TranSmart web API, preserving multiline line breaks.
 */
export async function translateTencent(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  const lines = text.split("\n");
  const sourceLang = direction === "zh2en" ? "zh" : "en";
  const targetLang = direction === "zh2en" ? "en" : "zh";

  const res = await requestWithTimeout(
    {
      url: TENCENT_ENDPOINT,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": CHROME_UA,
        Referer: "https://transmart.qq.com/",
      },
      body: JSON.stringify({
        header: { fn: "auto_translation", client_key: TENCENT_CLIENT_KEY },
        type: "plain",
        model_category: "normal",
        source: { lang: sourceLang, text_list: lines },
        target: { lang: targetLang },
      }),
    },
    { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "腾讯翻译" },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `腾讯翻译请求失败（HTTP ${res.status}）`, {
      status: res.status,
      serviceName: "腾讯翻译",
    });
  }

  const json = parseJsonResponse(res, "腾讯翻译");
  if (!isRecord(json) || !Array.isArray(json.auto_translation) || typeof json.auto_translation[0] !== "string") {
    throw new SentenceEngineError("BAD_RESPONSE", "腾讯翻译返回了无法识别的结果", { serviceName: "腾讯翻译" });
  }

  const translated = json.auto_translation.map((item) => (typeof item === "string" ? item : "")).join("\n");
  if (!translated.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "腾讯翻译返回了空译文", { serviceName: "腾讯翻译" });
  }
  return { translation: translated, direction, engineId: "tencent", engineLabel: "腾讯翻译" };
}

function splitTextForYoudao(text: string, limit = YOUDAO_CHUNK_LIMIT): string[] {
  if (text.length <= limit) return [text];

  const chunks: string[] = [];
  let current = "";
  const lines = text.split("\n");

  const pushSlice = (segment: string) => {
    let rest = segment;
    while (rest.length > limit) {
      let cut = rest.lastIndexOf(" ", limit);
      if (cut < Math.floor(limit * 0.5)) cut = limit;
      chunks.push(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
    }
    if (rest) chunks.push(rest);
  };

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= limit) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
      current = "";
    }
    if (line.length <= limit) {
      current = line;
    } else {
      pushSlice(line);
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text];
}

/**
 * Translates a Chinese or English sentence via Youdao jsonapi_s `fanyi.tran`, chunking long text safely.
 */
export async function translateYoudaoSentence(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  const chunks = splitTextForYoudao(text);
  const translatedChunks: string[] = [];

  for (const chunk of chunks) {
    if (!chunk.trim()) {
      translatedChunks.push("");
      continue;
    }
    const url = `${YOUDAO_JSONAPI_ENDPOINT}?doctype=json&jsonversion=4&q=${encodeURIComponent(chunk)}`;
    const res = await requestWithTimeout(
      {
        url,
        method: "GET",
        headers: {
          "User-Agent": CHROME_UA,
          Accept: "application/json",
          Referer: "https://dict.youdao.com",
        },
      },
      { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "有道翻译" },
    );

    if (res.status < 200 || res.status >= 300) {
      throw new SentenceEngineError("HTTP", `有道翻译请求失败（HTTP ${res.status}）`, {
        status: res.status,
        serviceName: "有道翻译",
      });
    }

    const json = parseJsonResponse(res, "有道翻译");
    const tran =
      isRecord(json) && isRecord(json.fanyi) && typeof json.fanyi.tran === "string"
        ? json.fanyi.tran.trim()
        : "";
    if (!tran) {
      throw new SentenceEngineError("BAD_RESPONSE", "有道翻译未返回整句译文", { serviceName: "有道翻译" });
    }
    translatedChunks.push(tran);
  }

  return {
    translation: translatedChunks.join("\n"),
    direction,
    engineId: "youdao",
    engineLabel: "有道翻译",
  };
}

function parseGoogleClients5(json: unknown): string {
  if (!Array.isArray(json) || json.length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google 翻译返回了无法识别的结果", { serviceName: "Google 翻译" });
  }
  let output = "";
  for (const item of json) {
    if (typeof item === "string") {
      output += item;
    } else if (Array.isArray(item) && typeof item[0] === "string") {
      output += item[0];
    }
  }
  if (!output.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google 翻译返回了空译文", { serviceName: "Google 翻译" });
  }
  return output;
}

/**
 * Translates text using Google Translate unofficial gtx endpoint with clients5 fallback on 429/403.
 */
export async function translateGoogle(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  const sl = direction === "zh2en" ? "zh-CN" : "auto";
  const tl = direction === "zh2en" ? "en" : "zh-CN";
  const query = new URLSearchParams({
    client: "gtx",
    sl,
    tl,
    dt: "t",
    q: text,
  });

  const res = await requestWithTimeout(
    {
      url: `${GOOGLE_ENDPOINT}?${query.toString()}`,
      method: "GET",
      headers: {
        "User-Agent": CHROME_UA,
      },
    },
    { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "Google 翻译" },
  );

  if (res.status === 429 || res.status === 403) {
    const fallbackQuery = new URLSearchParams({
      client: "dict-chrome-ex",
      sl,
      tl,
      q: text,
    });
    const fallbackRes = await requestWithTimeout(
      {
        url: `${GOOGLE_CLIENTS5_ENDPOINT}?${fallbackQuery.toString()}`,
        method: "GET",
        headers: {
          "User-Agent": CHROME_UA,
        },
      },
      { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "Google 翻译" },
    );

    if (fallbackRes.status < 200 || fallbackRes.status >= 300) {
      throw new SentenceEngineError("HTTP", `Google 翻译请求失败（HTTP ${fallbackRes.status}）`, {
        status: fallbackRes.status,
        serviceName: "Google 翻译",
      });
    }
    const fallbackJson = parseJsonResponse(fallbackRes, "Google 翻译");
    return {
      translation: parseGoogleClients5(fallbackJson),
      direction,
      engineId: "google",
      engineLabel: "Google 翻译",
    };
  }

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `Google 翻译请求失败（HTTP ${res.status}）`, {
      status: res.status,
      serviceName: "Google 翻译",
    });
  }

  const json = parseJsonResponse(res, "Google 翻译");
  if (!Array.isArray(json) || !Array.isArray(json[0]) || json[0].length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google 翻译返回了无法识别的结果", { serviceName: "Google 翻译" });
  }

  let output = "";
  for (const seg of json[0]) {
    if (Array.isArray(seg) && typeof seg[0] === "string") {
      output += seg[0];
    }
  }
  if (!output.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google 翻译返回了空译文", { serviceName: "Google 翻译" });
  }

  return { translation: output, direction, engineId: "google", engineLabel: "Google 翻译" };
}
