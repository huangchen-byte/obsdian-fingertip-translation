export interface TtsTextSpan {
  rawStart: number;
  rawEnd: number;
  spokenStart: number;
  spokenEnd: number;
}

export interface NormalizedTtsResult {
  spokenText: string;
  spans: TtsTextSpan[];
  changed: boolean;
  mapSpokenIndexToRaw: (spokenIndex: number) => number;
}

/**
 * Curated pronunciation overrides for common developer terms whose spelling often confuses TTS engines.
 * Keys are lowercase; values are spoken approximations used only for TTS synthesis.
 */
export const PRONUNCIATION_OVERRIDES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    pytest: "pie test",
    pypi: "pie pie",
    numpy: "num pie",
    scipy: "sigh pie",
    pytorch: "pie torch",
    npm: "N P M",
    npx: "N P X",
    pnpm: "P N P M",
    vite: "veet",
    vitest: "vee test",
    typescript: "type script",
    javascript: "java script",
    nodejs: "node J S",
    nextjs: "next J S",
    vuejs: "view J S",
    threejs: "three J S",
    webgl: "web G L",
    webgpu: "web G P U",
    github: "git hub",
    gitlab: "git lab",
    kubectl: "kube control",
    nginx: "engine X",
    sqlite: "sequel lite",
    graphql: "graph Q L",
    oauth: "O auth",
    esbuild: "E S build",
    eslint: "E S lint",
    tsconfig: "T S config",
    jsx: "J S X",
    tsx: "T S X",
    esm: "E S M",
    cjs: "C J S",
  }),
);

const PROTECTED_MIXED_CASE = new Set<string>([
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

const ALWAYS_ACRONYM_LOWER = new Set<string>([
  "api",
  "http",
  "https",
  "xml",
  "html",
  "css",
  "sql",
  "url",
  "uri",
  "cli",
  "sdk",
  "tts",
  "gpu",
  "cpu",
  "dom",
  "ssh",
  "tls",
  "ssl",
  "tcp",
  "udp",
  "dns",
  "jwt",
  "uuid",
  "mcp",
  "llm",
  "yaml",
  "toml",
  "svg",
  "png",
  "pdf",
  "utf",
  "rpc",
  "ipc",
  "crud",
  "ast",
  "rgb",
]);

const PRESERVE_UPPERCASE_ACRONYMS = new Set<string>([
  ...ALWAYS_ACRONYM_LOWER,
  "id",
  "io",
  "os",
  "db",
  "ai",
  "ui",
  "ux",
  "pr",
  "ci",
  "cd",
  "ram",
  "json",
  "rest",
]);

const SEPARATOR_RE = /[_‐‑-]/;
const CAMEL_BOUNDARY_RE = /[a-z0-9][A-Z]|[A-Z]{2,}[a-z]/;
const NOISE_SINGLE_CHAR_RE = /^[/／\\`|~^*#<>[\]{}]$/;

function isAsciiWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

function normalizeCompoundIdentifier(token: string): string {
  if (/^\d+$/.test(token)) {
    return token;
  }

  const lowerWhole = token.toLowerCase();
  const wholeOverride = PRONUNCIATION_OVERRIDES.get(lowerWhole);
  if (wholeOverride) {
    return wholeOverride;
  }

  if (PROTECTED_MIXED_CASE.has(token)) {
    return token;
  }

  const hasSeparator = SEPARATOR_RE.test(token);
  const hasCamel = CAMEL_BOUNDARY_RE.test(token);

  if (!hasSeparator && !hasCamel) {
    if (ALWAYS_ACRONYM_LOWER.has(lowerWhole)) {
      return token.toUpperCase();
    }
    return token;
  }

  const rawParts = token
    .split(/[_‐‑-]+/)
    .flatMap((seg) =>
      seg
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(/\s+/),
    )
    .filter(Boolean);

  if (rawParts.length === 0) {
    return token;
  }

  const outParts: string[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i]!;
    const lower = part.toLowerCase();
    const override = PRONUNCIATION_OVERRIDES.get(lower);
    if (override) {
      outParts.push(override);
      continue;
    }
    if (ALWAYS_ACRONYM_LOWER.has(lower)) {
      outParts.push(part.toUpperCase());
      continue;
    }
    if (/^[A-Z]{2,}$/.test(part)) {
      outParts.push(PRESERVE_UPPERCASE_ACRONYMS.has(lower) ? part : lower);
      continue;
    }
    if (/^[A-Z][a-z]+$/.test(part) && (rawParts.length > 1 || i > 0)) {
      outParts.push(lower);
      continue;
    }
    outParts.push(part);
  }

  return outParts.join(" ");
}

interface RawPiece {
  rawStart: number;
  rawEnd: number;
  text: string;
  isSpace: boolean;
}

/**
 * Normalizes text for TTS synthesis by cleaning slashes and code noise, splitting compound technical
 * identifiers, and applying curated developer-term pronunciation overrides while keeping raw index offsets.
 */
export function normalizeForTts(rawText: string): NormalizedTtsResult {
  const pieces: RawPiece[] = [];
  let i = 0;

  while (i < rawText.length) {
    const prev = i > 0 ? rawText[i - 1] : undefined;

    // 1. Language tokens containing punctuation (`C++`, `C#`, `F#`)
    if (!isAsciiWordChar(prev)) {
      if (rawText.startsWith("C++", i) || rawText.startsWith("c++", i)) {
        const next = rawText[i + 3];
        if (!isAsciiWordChar(next) && next !== "+") {
          pieces.push({ rawStart: i, rawEnd: i + 3, text: "C plus plus", isSpace: false });
          i += 3;
          continue;
        }
      }
      if (
        (rawText.startsWith("C#", i) || rawText.startsWith("c#", i)) &&
        !isAsciiWordChar(rawText[i + 2]) &&
        rawText[i + 2] !== "#"
      ) {
        pieces.push({ rawStart: i, rawEnd: i + 2, text: "C sharp", isSpace: false });
        i += 2;
        continue;
      }
      if (
        (rawText.startsWith("F#", i) || rawText.startsWith("f#", i)) &&
        !isAsciiWordChar(rawText[i + 2]) &&
        rawText[i + 2] !== "#"
      ) {
        pieces.push({ rawStart: i, rawEnd: i + 2, text: "F sharp", isSpace: false });
        i += 2;
        continue;
      }
    }

    // 2. Multi-character protocol/operator/separator noise (`://`, `::`, `=>`, `->`, `--+`)
    const multiMatch = rawText.slice(i).match(/^(?::\/\/|::|=>|->|[-‐‑]{2,})/);
    if (multiMatch) {
      const len = multiMatch[0].length;
      pieces.push({ rawStart: i, rawEnd: i + len, text: " ", isSpace: true });
      i += len;
      continue;
    }

    // 3. Whitespace runs
    const wsMatch = rawText.slice(i).match(/^\s+/);
    if (wsMatch) {
      const len = wsMatch[0].length;
      pieces.push({ rawStart: i, rawEnd: i + len, text: " ", isSpace: true });
      i += len;
      continue;
    }

    // 4. Single-character slash / code / Markdown noise
    const ch = rawText[i]!;
    if (NOISE_SINGLE_CHAR_RE.test(ch)) {
      pieces.push({ rawStart: i, rawEnd: i + 1, text: " ", isSpace: true });
      i += 1;
      continue;
    }

    // 5. Contractions and possessives (`don't`, `it's`, `user's`)
    const contractionMatch = rawText.slice(i).match(/^[A-Za-z]+(?:['’][A-Za-z]+)+(?![A-Za-z0-9_‐‑-])/);
    if (contractionMatch) {
      const token = contractionMatch[0];
      pieces.push({ rawStart: i, rawEnd: i + token.length, text: token, isSpace: false });
      i += token.length;
      continue;
    }

    // 6. ASCII words and compound identifiers (`deepseek-api`, `user_message_delta`, `XMLHttpRequest`)
    const identMatch = rawText.slice(i).match(/^[A-Za-z0-9]+(?:[_‐‑-][A-Za-z0-9]+)*/);
    if (identMatch) {
      const token = identMatch[0];
      const spoken = normalizeCompoundIdentifier(token);
      pieces.push({ rawStart: i, rawEnd: i + token.length, text: spoken, isSpace: false });
      i += token.length;
      continue;
    }

    // 7. All other characters (CJK, natural punctuation, numbers sign, quotes, etc.)
    pieces.push({ rawStart: i, rawEnd: i + 1, text: ch, isSpace: false });
    i += 1;
  }

  // Trim leading and trailing whitespace pieces and collapse adjacent spaces.
  let first = 0;
  while (first < pieces.length && pieces[first]!.isSpace) first++;
  let last = pieces.length - 1;
  while (last >= first && pieces[last]!.isSpace) last--;

  const spans: TtsTextSpan[] = [];
  let spokenText = "";
  let prevWasSpace = false;

  for (let idx = first; idx <= last; idx++) {
    const piece = pieces[idx]!;
    if (piece.isSpace) {
      if (prevWasSpace) continue;
      prevWasSpace = true;
    } else {
      prevWasSpace = false;
    }
    const spokenStart = spokenText.length;
    spokenText += piece.text;
    const spokenEnd = spokenText.length;
    spans.push({
      rawStart: piece.rawStart,
      rawEnd: piece.rawEnd,
      spokenStart,
      spokenEnd,
    });
  }

  const mapSpokenIndexToRaw = (spokenIndex: number): number => {
    if (spokenIndex <= 0) return 0;
    if (!spokenText || spokenIndex >= spokenText.length) return rawText.length;

    for (const span of spans) {
      if (spokenIndex < span.spokenStart) {
        return span.rawStart;
      }
      if (spokenIndex <= span.spokenEnd) {
        if (spokenIndex === span.spokenStart) return span.rawStart;
        if (spokenIndex === span.spokenEnd) return span.rawEnd;
        const spanLen = span.spokenEnd - span.spokenStart;
        const ratio = spanLen > 0 ? (spokenIndex - span.spokenStart) / spanLen : 1;
        return Math.min(
          rawText.length,
          Math.max(0, span.rawStart + Math.round(ratio * (span.rawEnd - span.rawStart))),
        );
      }
    }

    return rawText.length;
  };

  return {
    spokenText,
    spans,
    changed: spokenText !== rawText,
    mapSpokenIndexToRaw,
  };
}

/**
 * Determines whether a single-word/short-phrase lookup should bypass Youdao audio and route to
 * neural TTS normalization (e.g. camelCase, snake_case, tech overrides, or non-dictionary hyphens).
 */
export function shouldBypassYoudaoWord(
  trimmed: string,
  options?: { preferYoudaoHyphenWord?: boolean },
): boolean {
  const words = trimmed.split(/\s+/).filter(Boolean);
  for (const word of words) {
    if (PRONUNCIATION_OVERRIDES.has(word.toLowerCase())) {
      return true;
    }
    if (!PROTECTED_MIXED_CASE.has(word) && CAMEL_BOUNDARY_RE.test(word)) {
      return true;
    }
    if (SEPARATOR_RE.test(word)) {
      const parts = word.split(/[_‐‑-]+/).filter(Boolean);
      for (const part of parts) {
        if (PRONUNCIATION_OVERRIDES.has(part.toLowerCase())) {
          return true;
        }
      }
      if (word.includes("_")) {
        return true;
      }
      if (/[-‐‑]/.test(word) && options?.preferYoudaoHyphenWord !== true) {
        return true;
      }
    }
  }
  return false;
}
