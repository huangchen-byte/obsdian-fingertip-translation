/**
 * 有道词典整合版
 *
 * 1. 先请求 /jsonapi_s（Plus 接口，数据更丰富）
 * 2. 若返回无效或非 JSON，回退到 /w/ 网页解析
 * 3. 若均失败，返回结构化错误信息
 */

import { requestUrl } from "obsidian";

export interface YoudaoMeaning {
  pos: string;
  def: string;
}

export interface YoudaoPhonetics {
  us?: string;
  uk?: string;
}

export interface YoudaoTranslationResult {
  translation: string;
  meanings?: YoudaoMeaning[];
  phonetics?: YoudaoPhonetics;
  speakUrl?: string;
  error?: string;
  categories?: string[];
  examples?: Array<{ en: string; zh: string }>;
  examInfo?: {
    level?: string;
    frequency?: number;
    recommendationRate?: number;
  };
  source?: "plus" | "webpage";
}

interface YoudaoWordTrans {
  pos?: string;
  tran: string;
}

interface YoudaoPlusResponse {
  input?: string;
  meta?: {
    input?: string;
    guessLanguage?: string;
    isHasSimpleDict?: string;
    le?: string;
    lang?: string;
    dicts?: string[];
  };
  simple?: {
    query?: string;
    word?: Array<{
      usphone?: string;
      ukphone?: string;
      "return-phrase"?: string;
      usspeech?: string;
      ukspeech?: string;
    }>;
  };
  ec?: {
    web_trans?: string[];
    exam_type?: string[];
    word?:
      | {
          usphone?: string;
          ukphone?: string;
          trs?: YoudaoWordTrans[];
        }
      | Array<{
          usphone?: string;
          ukphone?: string;
          trs?: YoudaoWordTrans[];
        }>;
  };
  ee?: {
    word?: {
      trs?: YoudaoWordTrans[];
    };
  };
  blng_sents_part?: {
    "sentence-pair"?: Array<{
      sentence?: string;
      "sentence-eng"?: string;
      "sentence-translation"?: string;
    }>;
  };
  individual?: {
    trs?: YoudaoWordTrans[];
    level?: string;
    examInfo?: {
      recommendationRate?: number;
      frequency?: number;
    };
  };
}

function appendTransItems(target: YoudaoMeaning[], items: YoudaoWordTrans[] | undefined): void {
  if (!items) return;
  for (const item of items) {
    if (item.pos && item.tran) {
      target.push({ pos: item.pos, def: item.tran });
    } else if (item.tran) {
      target.push({ pos: "", def: item.tran });
    }
  }
}

async function translateWithPlusAPI(word: string): Promise<{
  result: YoudaoTranslationResult;
  isValid: boolean;
}> {
  const response = await requestUrl({
    url: `https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4&q=${encodeURIComponent(word)}`,
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      Accept: "application/json",
      Referer: "https://dict.youdao.com",
    },
    throw: false,
  });

  if (response.status !== 200) {
    return { result: { translation: "", error: `网络错误: ${response.status}` }, isValid: false };
  }

  let data: YoudaoPlusResponse;
  try {
    data = response.json as YoudaoPlusResponse;
  } catch {
    return { result: { translation: "", error: "PLUS_API_INVALID" }, isValid: false };
  }
  if (!data || typeof data !== "object") {
    return { result: { translation: "", error: "PLUS_API_INVALID" }, isValid: false };
  }

  const queryWord = data.meta?.input || data.simple?.query || data.input || "";
  const lowerQuery = queryWord.toLowerCase();
  const lowerWord = word.toLowerCase();
  const isValidResponse = lowerQuery.includes(lowerWord) || lowerWord.includes(lowerQuery);

  const phonetics: YoudaoPhonetics = {};
  if (data.simple?.word?.[0]) {
    const w = data.simple.word[0];
    if (w.usphone) phonetics.us = w.usphone;
    if (w.ukphone) phonetics.uk = w.ukphone;
  }
  if (!phonetics.us && data.ec?.word && !Array.isArray(data.ec.word)) {
    if (data.ec.word.usphone) phonetics.us = data.ec.word.usphone;
    if (data.ec.word.ukphone) phonetics.uk = data.ec.word.ukphone;
  }

  const meanings: YoudaoMeaning[] = [];
  if (data.ec?.word && !Array.isArray(data.ec.word)) {
    appendTransItems(meanings, data.ec.word.trs);
  }
  if (meanings.length === 0 && data.ec?.word && Array.isArray(data.ec.word)) {
    for (const ew of data.ec.word) {
      appendTransItems(meanings, ew.trs);
      if (meanings.length > 0) break;
    }
  }
  if (meanings.length === 0) {
    appendTransItems(meanings, data.ee?.word?.trs);
  }
  if (meanings.length === 0) {
    appendTransItems(meanings, data.individual?.trs);
  }
  const isCompoundTechToken = /[a-z0-9][A-Z]|[A-Z]{2,}[a-z]|[_‐‑-]/.test(word);
  if (meanings.length === 0 && !isCompoundTechToken && data.ec?.web_trans?.length) {
    for (const trans of data.ec.web_trans) {
      meanings.push({ pos: "", def: trans });
    }
  }

  const categories: string[] = [];
  if (data.ec?.exam_type) categories.push(...data.ec.exam_type);
  if (data.individual?.level) categories.push(data.individual.level);

  const examples: Array<{ en: string; zh: string }> = [];
  if (data.blng_sents_part?.["sentence-pair"]) {
    for (const sent of data.blng_sents_part["sentence-pair"].slice(0, 3)) {
      const en = (sent["sentence-eng"] || sent.sentence || "").replace(/<\/?b>/g, "").trim();
      const zh = sent["sentence-translation"] || "";
      if (en && zh) examples.push({ en, zh });
    }
  }

  const examInfo = data.individual?.examInfo
    ? {
        level: data.individual.level,
        frequency: data.individual.examInfo.frequency,
        recommendationRate: data.individual.examInfo.recommendationRate,
      }
    : undefined;

  if (meanings.length === 0) {
    if (!isValidResponse) {
      return { result: { translation: "", error: "PLUS_API_INVALID" }, isValid: false };
    }
    return { result: { translation: "", error: "未找到释义" }, isValid: false };
  }

  const textParts = meanings.map((m) => `${m.pos} ${m.def}`.trim()).filter(Boolean);
  return {
    isValid: true,
    result: {
      translation: textParts.join("  "),
      meanings,
      phonetics: Object.keys(phonetics).length > 0 ? phonetics : undefined,
      categories: categories.length > 0 ? [...new Set(categories)] : undefined,
      examples: examples.length > 0 ? examples : undefined,
      examInfo,
      source: "plus",
    },
  };
}

function parseDefinition(text: string): YoudaoMeaning | null {
  const match = text.match(
    /^(vi\.?|vt\.?|v\.?|n\.?|adj\.?|adv\.?|prep\.?|conj\.?|num\.?|pron\.?|art\.?|aux\.?|abbr\.?|linkword\.?)\s+(.+)/i,
  );
  if (match && match[1] && match[2]) {
    return { pos: match[1], def: match[2].trim() };
  }
  return null;
}

async function translateWithWebPage(word: string): Promise<YoudaoTranslationResult> {
  const response = await requestUrl({
    url: `https://dict.youdao.com/w/${encodeURIComponent(word)}`,
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      Accept: "text/html",
      Referer: "https://dict.youdao.com",
    },
    throw: false,
  });

  if (response.status !== 200) {
    return { translation: "", error: `网络错误: ${response.status}` };
  }

  const pageDoc = new DOMParser().parseFromString(response.text, "text/html");
  const phonetics: YoudaoPhonetics = {};
  pageDoc.querySelectorAll(".phonetic").forEach((el, index) => {
    const txt = el.textContent?.trim() || "";
    if (!txt) return;
    if (index === 0) phonetics.uk = txt;
    else if (index === 1) phonetics.us = txt;
  });

  if (!phonetics.uk) {
    const ukPhone = pageDoc.querySelector(".ukphone");
    if (ukPhone?.textContent) phonetics.uk = ukPhone.textContent.trim();
  }
  if (!phonetics.us) {
    const usPhone = pageDoc.querySelector(".usphone");
    if (usPhone?.textContent) phonetics.us = usPhone.textContent.trim();
  }

  const meanings: YoudaoMeaning[] = [];
  const phrsTab = pageDoc.querySelector("#phrsListTab");
  const firstUl = phrsTab?.querySelector("ul");
  if (firstUl) {
    const lis = firstUl.querySelectorAll(":scope > li");
    for (const li of Array.from(lis)) {
      const textContent = li.textContent?.trim() || "";
      if (
        textContent.includes("复数") ||
        textContent.includes("过去式") ||
        textContent.includes("进行式") ||
        textContent.includes("第三人称")
      ) {
        continue;
      }
      const cleanText = textContent.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
      if (!cleanText) continue;
      const parsed = parseDefinition(cleanText);
      if (parsed) {
        meanings.push(parsed);
      } else if (cleanText.length > 2) {
        meanings.push({ pos: "", def: cleanText });
      }
    }
  }

  const html = response.text;
  const categories: string[] = [];
  const rankMatches = html.match(/class="(?:via )?rank"[^>]*>([^<]+)</gi);
  if (rankMatches) {
    for (const match of rankMatches) {
      const catMatch = match.match(/>([^<]+)</);
      if (catMatch?.[1]) {
        categories.push(...catMatch[1].trim().split(/\s+/).filter(Boolean));
      }
    }
  }

  if (meanings.length === 0) {
    return { translation: "", error: "未找到释义" };
  }

  const textParts = meanings.map((m) => `${m.pos} ${m.def}`.trim()).filter(Boolean);
  return {
    translation: textParts.join("  "),
    meanings,
    phonetics: Object.keys(phonetics).length > 0 ? phonetics : undefined,
    categories: categories.length > 0 ? [...new Set(categories)] : undefined,
    source: "webpage",
  };
}

/**
 * Looks up a word or short phrase using Youdao Dictionary Plus API with HTML page fallback.
 */
export async function translateYoudao(text: string): Promise<YoudaoTranslationResult> {
  if (!text.trim()) {
    return { translation: "", error: "翻译内容不能为空" };
  }

  if (text.length > 200) {
    return { translation: "", error: "文本过长" };
  }

  const word = text.trim();
  const lowerWord = word.toLowerCase();
  const isCompoundTechToken = /[a-z0-9][A-Z]|[A-Z]{2,}[a-z]|[_‐‑-]/.test(word);

  try {
    const plusResult = await translateWithPlusAPI(word);
    if (plusResult.isValid) {
      return plusResult.result;
    }

    if (
      word !== lowerWord &&
      !isCompoundTechToken &&
      plusResult.result.error !== "PLUS_API_INVALID" &&
      !plusResult.result.error?.startsWith("网络错误")
    ) {
      const lowerPlusResult = await translateWithPlusAPI(lowerWord);
      if (lowerPlusResult.isValid) {
        return lowerPlusResult.result;
      }
    }

    if (plusResult.result.error === "PLUS_API_INVALID") {
      const webResult = await translateWithWebPage(word);
      if (!webResult.error) {
        return webResult;
      }
    }

    return {
      translation: "",
      error: `未找到"${word}"的释义`,
    };
  } catch (error) {
    return {
      translation: "",
      error: `请求失败: ${error instanceof Error ? error.message : "未知错误"}`,
    };
  }
}
