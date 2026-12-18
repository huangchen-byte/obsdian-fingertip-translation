export type TranslationDirection = "en2zh" | "zh2en";
export type LookupKind = "word" | "sentence";

export const YOUDAO_SENTENCE_MAX_CHUNK = 500;

const CJK_TEST_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const CJK_GLOBAL_RE = /[\u3400-\u9fff\uf900-\ufaff]/g;
const LATIN_GLOBAL_RE = /[A-Za-z]/g;
const NON_ZH_EN_SCRIPT_RE =
  /[\u3040-\u30ff\uac00-\ud7af\u1100-\u11ff\u0400-\u04ff\u0600-\u06ff\u0370-\u03ff\u0e00-\u0e7f]/;
const ENGLISH_WORD_OR_PHRASE_RE =
  /^[A-Za-z]+(?:[-'][A-Za-z]+)*(?:\s+[A-Za-z]+(?:[-'][A-Za-z]+)*){0,2}$/;
const COMPOUND_IDENTIFIER_RE = /^[A-Za-z0-9]+(?:[_‐‑-][A-Za-z0-9]+)*$/;
const IDENTIFIER_SEPARATOR_RE = /[_‐‑-]/;
const IDENTIFIER_CAMEL_RE = /[a-z0-9][A-Z]|[A-Z]{2,}[a-z]/;
const PROTECTED_TRANSLATION_WORDS = new Set<string>([
  "iPhone",
  "iPad",
  "iPod",
  "iOS",
  "iCloud",
  "iTunes",
  "eBay",
  "YouTube",
  "LaTeX",
  "KaTeX",
]);
const UNAMBIGUOUS_ACRONYMS_LOWER = new Set<string>([
  "api",
  "http",
  "https",
  "xml",
  "html",
  "css",
  "sql",
  "url",
  "uri",
  "json",
  "yaml",
  "cli",
  "sdk",
  "tts",
  "gpu",
  "cpu",
  "dom",
  "ssh",
  "tls",
  "ssl",
  "jwt",
  "uuid",
  "mcp",
  "llm",
]);
const PRESERVE_UPPERCASE_ACRONYMS = new Set<string>([
  ...UNAMBIGUOUS_ACRONYMS_LOWER,
  "id",
  "io",
  "os",
  "db",
  "ai",
  "ui",
  "ux",
]);

/**
 * Checks whether the text contains CJK ideographs.
 */
export function hasCjk(text: string): boolean {
  return CJK_TEST_RE.test(text);
}

/**
 * Detects translation direction between Chinese and English using CJK/Latin weight heuristics.
 */
export function detectDirection(text: string): TranslationDirection {
  const cjk = text.match(CJK_GLOBAL_RE)?.length ?? 0;
  const latin = text.match(LATIN_GLOBAL_RE)?.length ?? 0;
  if (cjk > 0 && cjk * 5 >= latin) {
    return "zh2en";
  }
  return "en2zh";
}

/**
 * Classifies whether selected text should try Youdao word/phrase lookup or route straight to sentence translation.
 */
export function classifyLookupText(text: string): LookupKind {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 48) {
    return "sentence";
  }
  return ENGLISH_WORD_OR_PHRASE_RE.test(trimmed) ? "word" : "sentence";
}

/**
 * Checks whether text is primarily Chinese/English (so Youdao jsonapi_s sentence mode handles it reliably).
 */
export function isYoudaoSentenceEligible(text: string): boolean {
  if (NON_ZH_EN_SCRIPT_RE.test(text)) {
    return false;
  }
  return hasCjk(text) || /[A-Za-z]/.test(text);
}

/**
 * Expands standalone hyphenated, snake_case, or camelCase technical identifiers into space-separated
 * words for sentence translation fallback, returning null when the input does not need expansion.
 */
export function expandCompoundIdentifierForTranslation(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 64 || /\s/.test(trimmed) || /^\d+$/.test(trimmed)) {
    return null;
  }
  if (!COMPOUND_IDENTIFIER_RE.test(trimmed) || PROTECTED_TRANSLATION_WORDS.has(trimmed)) {
    return null;
  }
  if (!IDENTIFIER_SEPARATOR_RE.test(trimmed) && !IDENTIFIER_CAMEL_RE.test(trimmed)) {
    return null;
  }

  const rawParts = trimmed
    .split(/[_‐‑-]+/)
    .flatMap((seg) =>
      seg
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(/\s+/),
    )
    .filter(Boolean);

  if (rawParts.length === 0) {
    return null;
  }

  const outParts = rawParts.map((part, idx) => {
    const lower = part.toLowerCase();
    if (UNAMBIGUOUS_ACRONYMS_LOWER.has(lower)) {
      return part.toUpperCase();
    }
    if (/^[A-Z]{2,}$/.test(part)) {
      return PRESERVE_UPPERCASE_ACRONYMS.has(lower) ? part : lower;
    }
    if (/^[A-Z][a-z]+$/.test(part) && (rawParts.length > 1 || idx > 0)) {
      return lower;
    }
    return part;
  });

  const expanded = outParts.join(" ");
  return expanded !== trimmed ? expanded : null;
}
