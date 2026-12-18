import { SentenceEngineError, requestWithTimeout } from "./engine-http";

const BING_TRANSLATOR_URL = "https://cn.bing.com/translator";
const BING_SESSION_TIMEOUT_MS = 8000;

export const BING_EDGE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0";

export interface BingSession {
  key: string;
  token: string;
  ig: string;
  iid: string;
  host: string;
  exp: number;
}

let cachedBingSession: BingSession | null = null;
let pendingBingSession: Promise<BingSession> | null = null;

/**
 * Clears cached Microsoft Bing translator session state (primarily for unit tests).
 */
export function resetBingSessionCache(): void {
  cachedBingSession = null;
  pendingBingSession = null;
}

function extractBingHost(html: string): string {
  const canonicalMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i);
  if (canonicalMatch?.[1]) {
    try {
      const url = new URL(canonicalMatch[1]);
      if (url.protocol === "https:" && (url.hostname === "bing.com" || url.hostname.endsWith(".bing.com"))) {
        return url.hostname;
      }
    } catch {
      // Fallback to cn.bing.com on invalid canonical URL.
    }
  }
  return "cn.bing.com";
}

/**
 * Parses Bing Translator HTML page credentials (key, token, TTL, IG, IID) and regional host.
 */
export function parseBingAuth(html: string, now = Date.now()): BingSession {
  const abuse = html.match(/params_AbusePreventionHelper\s*=\s*\[\s*(\d+)\s*,\s*"([^"]+)"\s*,\s*(\d+)\s*\]/);
  const ig = html.match(/IG\s*:\s*"([A-Fa-f0-9]+)"/);
  const iid =
    html.match(/data-iid\s*=\s*"(translator\.[^"]+)"/) ??
    html.match(/data-iid\s*=\s*"([^"]+)"/);

  if (!abuse || !ig || !iid) {
    throw new SentenceEngineError("BAD_RESPONSE", "微软翻译页面凭证解析失败", { serviceName: "微软翻译" });
  }

  const ttl = Number(abuse[3]);
  const exp = now + Math.max(ttl - 60_000, 0);
  return {
    key: abuse[1]!,
    token: abuse[2]!,
    ig: ig[1]!,
    iid: iid[1]!,
    host: extractBingHost(html),
    exp,
  };
}

/**
 * Fetches and caches Bing Translator session credentials with concurrent request deduplication.
 */
export async function getBingSession(force: boolean, signal?: AbortSignal): Promise<BingSession> {
  const now = Date.now();
  if (!force && cachedBingSession && cachedBingSession.exp > now + 15_000) {
    return cachedBingSession;
  }
  if (!force && pendingBingSession) {
    return pendingBingSession;
  }

  const task = (async () => {
    const res = await requestWithTimeout(
      {
        url: BING_TRANSLATOR_URL,
        method: "GET",
        headers: {
          "User-Agent": BING_EDGE_UA,
          Accept: "text/html,application/xhtml+xml",
        },
      },
      { timeoutMs: BING_SESSION_TIMEOUT_MS, signal, serviceName: "微软翻译" },
    );

    if (res.status < 200 || res.status >= 300) {
      throw new SentenceEngineError("HTTP", `微软翻译请求失败（HTTP ${res.status}）`, {
        status: res.status,
        serviceName: "微软翻译",
      });
    }

    const session = parseBingAuth(res.text || "", Date.now());
    cachedBingSession = session;
    return session;
  })();

  pendingBingSession = task;
  try {
    return await task;
  } finally {
    if (pendingBingSession === task) {
      pendingBingSession = null;
    }
  }
}
