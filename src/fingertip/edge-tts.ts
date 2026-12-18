import { randomBytes } from "node:crypto";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { escapeSsml } from "./tts-chunker";
import type { FingertipTtsRate } from "./types";

const EDGE_TTS_HOST = "speech.platform.bing.com";
const EDGE_TTS_PORT = 443;
const EDGE_TTS_PATH_PREFIX = "/consumer/speech/synthesize/readaloud/edge/v1";
const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "143.0.3650.75";
const CHROMIUM_MAJOR_VERSION = "143";
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const EDGE_TTS_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0`;
const EDGE_TTS_ORIGIN = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold";
const EDGE_TTS_TIMEOUT_MS = 10000;

const WIN_EPOCH_SEC = 11644473600n;
const GEC_WINDOW_SEC = 300n;
const TICKS_PER_SEC = 10000000n;

const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a, 0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba, 0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6, 0xf0c31573,
  0x7058ce4e, 0x7188e606, 0x00e5ab33, 0xd258b060, 0x72766564,
];
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
];
const SHA256_ADJ = 0xc9dc06a7;
const SHA256_K_BLOCK = [...SHA256_K.slice(0, 14), SHA256_ADJ, ...SHA256_K.slice(15)];
const CS64_COEFF: ReadonlyArray<readonly [number, number]> = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type EdgeTtsFetcher = (
  chunk: string,
  params: { lang: string; voice: string; rate: FingertipTtsRate },
) => Promise<ArrayBuffer>;

let edgeClockSkewMs = 0;
let edgeTtsFetcherOverride: EdgeTtsFetcher | null = null;

/**
 * Overrides Edge TTS audio synthesis for offline unit tests; pass null to restore real WebSocket synthesis.
 */
export function setEdgeTtsFetcherForTest(fn: EdgeTtsFetcher | null): void {
  edgeTtsFetcherOverride = fn;
}

/**
 * Resets accumulated clock skew correction for Edge TTS Sec-MS-GEC token generation.
 */
export function resetEdgeClockSkew(): void {
  edgeClockSkewMs = 0;
}

/**
 * Adjusts Edge TTS clock skew from an HTTP Date response header; returns true when parsed cleanly.
 */
export function adjustEdgeClockSkewFromDateHeader(
  dateHeader: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!dateHeader) return false;
  const serverMs = Date.parse(dateHeader);
  if (!Number.isFinite(serverMs)) return false;
  edgeClockSkewMs = serverMs - nowMs;
  return true;
}

const rotr = (v: number, n: number): number => ((v >>> n) | (v << (32 - n))) >>> 0;
const rol16 = (v: number): number => ((v << 16) | (v >>> 16)) >>> 0;
const imul = (a: number, b: number): number => Math.imul(a, b) >>> 0;
const sigma0 = (v: number): number => (rotr(v, 7) ^ rotr(v, 18) ^ (v >>> 3)) >>> 0;
const sigma1 = (v: number): number => (rotr(v, 17) ^ rotr(v, 19) ^ (v >>> 10)) >>> 0;

function readUint32BE(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  const b3 = bytes[offset + 3] ?? 0;
  return ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  const b3 = bytes[offset + 3] ?? 0;
  return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
}

function writeUint32BE(bytes: Uint8Array, offset: number, val: number): void {
  bytes[offset] = (val >>> 24) & 0xff;
  bytes[offset + 1] = (val >>> 16) & 0xff;
  bytes[offset + 2] = (val >>> 8) & 0xff;
  bytes[offset + 3] = val & 0xff;
}

function writeUint32LE(bytes: Uint8Array, offset: number, val: number): void {
  bytes[offset] = val & 0xff;
  bytes[offset + 1] = (val >>> 8) & 0xff;
  bytes[offset + 2] = (val >>> 16) & 0xff;
  bytes[offset + 3] = (val >>> 24) & 0xff;
}

function toUpperHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0").toUpperCase();
  }
  return out;
}

function toLowerHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? (bytes[i + 1] ?? 0) : 0;
    const b2 = hasB2 ? (bytes[i + 2] ?? 0) : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >>> 18) & 0x3f] ?? "";
    out += BASE64_CHARS[(triplet >>> 12) & 0x3f] ?? "";
    out += hasB1 ? (BASE64_CHARS[(triplet >>> 6) & 0x3f] ?? "") : "=";
    out += hasB2 ? (BASE64_CHARS[triplet & 0x3f] ?? "") : "=";
  }
  return out;
}

function concatBytes(parts: ReadonlyArray<Uint8Array>): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function sha256Rounds(state: number[], words: number[], firstRound = 0): number[] {
  let [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = state;
  const kTable = firstRound === 14 ? SHA256_K_BLOCK : SHA256_K;
  for (let i = firstRound; i < 64; i++) {
    const s1Val = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
    const ch = (g ^ (e & (f ^ g))) >>> 0;
    const t1 = (h + s1Val + ch + (kTable[i] ?? 0) + (words[i] ?? 0)) >>> 0;
    const s0Val = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
    const maj = ((a & b) | (c & (a | b))) >>> 0;
    const t2 = (s0Val + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function expandSchedule(words: number[], start = 16): void {
  for (let i = start; i < 64; i++) {
    words[i] =
      (sigma1(words[i - 2] ?? 0) + (words[i - 7] ?? 0) + sigma0(words[i - 15] ?? 0) + (words[i - 16] ?? 0)) >>> 0;
  }
}

function tokenSha256Init(d7: Uint8Array): number[] {
  const words = new Array<number>(64).fill(0);
  words[14] = (((d7[0] ?? 0) << 16) | ((d7[1] ?? 0) << 8) | (d7[2] ?? 0)) >>> 0;
  words[15] = readUint32BE(d7, 3);
  for (let i = 16; i < 30; i++) {
    let val = SHA256_SCHEDULE[i - 16] ?? 0;
    if (i - 2 >= 14) {
      const w2 = words[i - 2] ?? 0;
      val = (val + (i === 16 ? (sigma1(w2) ^ 0x000b92c0) >>> 0 : sigma1(w2))) >>> 0;
    }
    if (i - 7 >= 14) {
      val = (val + (words[i - 7] ?? 0)) >>> 0;
    }
    if (i - 15 >= 14) {
      const w15 = words[i - 15] ?? 0;
      val = (val + (i === 29 ? (sigma0(w15) ^ 0x059c0b80) >>> 0 : sigma0(w15))) >>> 0;
    }
    words[i] = val >>> 0;
  }
  words[30] =
    (sigma1(words[28] ?? 0) +
      (words[23] ?? 0) +
      sigma0(words[15] ?? 0) +
      (words[14] ?? 0) +
      SHA256_ADJ -
      (SHA256_K[14] ?? 0)) >>>
    0;
  expandSchedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return SHA256_INITIAL.map((x, i) => (x + (working[i] ?? 0)) >>> 0);
}

function tokenSha256(data: Uint8Array): Uint8Array {
  const length = 57 + data.length;
  const rem = data.subarray(7);
  const padZeroLen = (((55 - length) % 64) + 64) % 64;
  const padded = new Uint8Array(rem.length + 1 + padZeroLen + 8);
  padded.set(rem, 0);
  padded[rem.length] = 0x80;
  const bitLen = BigInt(length) * 8n;
  new DataView(padded.buffer, padded.byteOffset, padded.byteLength).setBigUint64(padded.length - 8, bitLen, false);

  let state = tokenSha256Init(data.subarray(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words = new Array<number>(64).fill(0);
    for (let j = 0; j < 16; j++) {
      words[j] = readUint32BE(padded, off + j * 4);
    }
    expandSchedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = state.map((x, i) => (x + (working[i] ?? 0)) >>> 0);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    writeUint32BE(out, i * 4, state[i] ?? 0);
  }
  return out;
}

function cs64Digest(data: Uint8Array, digest: Uint8Array): string {
  const keyA = (readUint32LE(digest, 0) | 1) >>> 0;
  const keyB = (readUint32LE(digest, 4) | 1) >>> 0;
  const facA = imul(keyA, 0x82893933);
  const facB = imul(keyB, 0x82893933);

  const terms = CS64_COEFF.map(([c], i) => imul(c, i % 2 === 0 ? facA : facB));
  const offsets = CS64_COEFF.map(([, o]) => o >>> 0);

  const src = new Uint8Array(1 + data.length);
  src[0] = 0;
  src.set(data, 1);
  const padLen = (4 - (src.length % 4)) % 4;
  const padded = padLen ? concatBytes([src, new Uint8Array(padLen)]) : src;

  const words: number[] = [];
  for (let i = 0; i < padded.length; i += 4) {
    words.push(readUint32LE(padded, i));
  }
  if (words.length % 2 === 1) words.push(0);

  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? 0;
    let term = imul(w, i % 2 === 0 ? keyA : keyB);
    let off = imul(rol16(w), i % 2 === 0 ? 0xef0569fb : 0xc31713db);
    if (i === 0) {
      term = (term + imul(0xf2f90b1a, facA)) >>> 0;
      off = (off + 0x0b1a0000) >>> 0;
    }
    terms.push(term >>> 0);
    offsets.push(off >>> 0);
  }

  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;

  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i] ?? 0;
    const y = terms[i + 1] ?? 0;
    let t = rol16(((offsets[i] ?? 0) + x) >>> 0);
    let q = imul(t, 0x76f50f34);
    swapAcc = (swapAcc + ((imul(rol16(q), 0xc3efea97) + q) >>> 0)) >>> 0;

    t = rol16(((offsets[i + 1] ?? 0) + y) >>> 0);
    q = imul(t, 0x1881ce3c);
    swapLast = (imul(rol16(q), 0x35bd1ec9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (imul(state, keyA) + x) >>> 0;
    state = imul(rol16(state), 0xcf98b111);
    state = imul(rol16(state), 0x87085b9f);
    state = imul(rol16(state), 0x12ceb96d);
    state = imul(rol16(state), 0x257e1d83);
    acc = (acc + state) >>> 0;

    t = (imul(state, keyB) + y) >>> 0;
    t = imul(rol16(t), 0xa27416f5);
    t = imul(rol16(t), 0xd38396ff);
    state = imul(rol16(imul(rol16(t), 0x7c932b89)), 0xbfa49f69);
    acc = (acc + state) >>> 0;
  }

  const out = new Uint8Array(8);
  writeUint32LE(out, 0, (swapLast ^ state) >>> 0);
  writeUint32LE(out, 4, (swapAcc ^ acc) >>> 0);
  return toUpperHex(out);
}

/**
 * Generates the v2 Sec-MS-GEC token required by Edge Read Aloud TTS WebSocket handshakes.
 */
export function generateSecMsGecV2(unixSeconds?: number): string {
  const sec =
    typeof unixSeconds === "number"
      ? BigInt(Math.floor(unixSeconds))
      : BigInt(Math.floor((Date.now() + edgeClockSkewMs) / 1000));
  const winSec = sec + WIN_EPOCH_SEC;
  const rounded = winSec - (winSec % GEC_WINDOW_SEC);
  const ticks = rounded * TICKS_PER_SEC;
  const data = textEncoder.encode(`${ticks}${TRUSTED_CLIENT_TOKEN}`);
  const digest = tokenSha256(data);
  const cs64 = cs64Digest(data, digest);
  return `${cs64}-${toUpperHex(digest)}`;
}

/**
 * Builds the SSML payload expected by Microsoft Edge Read Aloud TTS.
 */
export function buildEdgeSsml(
  chunk: string,
  params: { lang: string; voice: string; rate: FingertipTtsRate },
): string {
  return `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${params.lang}'><voice name='${params.voice}'><prosody pitch='+0Hz' rate='${params.rate}' volume='+0%'>${escapeSsml(chunk)}</prosody></voice></speak>`;
}

function getEnvProxyUrl(): URL | null {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const env = proc?.env;
  if (!env) return null;
  const noProxy = (env.NO_PROXY || env.no_proxy || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  for (const rule of noProxy) {
    if (rule === "*" || EDGE_TTS_HOST === rule || EDGE_TTS_HOST.endsWith(rule.startsWith(".") ? rule : `.${rule}`)) {
      return null;
    }
  }
  const rawProxy = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy;
  if (!rawProxy) return null;
  try {
    const parsed = new URL(rawProxy.includes("://") ? rawProxy : `http://${rawProxy}`);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed;
    }
  } catch {
    // Ignore malformed proxy env vars and fall back to direct connection.
  }
  return null;
}

function connectViaHttpProxy(proxyUrl: URL, timeoutMs: number): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const proxyPort = Number(proxyUrl.port) || (proxyUrl.protocol === "https:" ? 443 : 80);
    let settled = false;
    let rawSock: Socket | null = null;
    let buffered = "";

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      rawSock?.destroy();
      reject(new Error("Proxy CONNECT timeout"));
    }, timeoutMs);

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rawSock?.destroy();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const socket = netConnect({ host: proxyUrl.hostname, port: proxyPort }, () => {
      const connectLines = [
        `CONNECT ${EDGE_TTS_HOST}:${EDGE_TTS_PORT} HTTP/1.1`,
        `Host: ${EDGE_TTS_HOST}:${EDGE_TTS_PORT}`,
      ];
      if (proxyUrl.username || proxyUrl.password) {
        const creds = `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`;
        connectLines.push(`Proxy-Authorization: Basic ${encodeBase64(textEncoder.encode(creds))}`);
      }
      connectLines.push("", "");
      socket.write(connectLines.join("\r\n"));
    });
    rawSock = socket;

    const onData = (chunk: Uint8Array) => {
      buffered += textDecoder.decode(chunk, { stream: true });
      const headerEnd = buffered.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;

      socket.removeListener("data", onData);
      socket.removeListener("error", fail);
      socket.removeListener("close", onEarlyClose);

      const statusLine = buffered.slice(0, buffered.indexOf("\r\n"));
      if (!/^HTTP\/\d\.\d\s+200\b/.test(statusLine)) {
        fail(new Error(`Proxy CONNECT rejected: ${statusLine}`));
        return;
      }

      clearTimeout(timer);
      settled = true;
      const tlsSocket = tlsConnect({ socket, servername: EDGE_TTS_HOST });
      resolve(tlsSocket);
    };

    const onEarlyClose = () => fail(new Error("Proxy socket closed before tunnel established"));
    socket.on("data", onData);
    socket.on("error", fail);
    socket.on("close", onEarlyClose);
  });
}

async function openEdgeTlsSocket(timeoutMs: number): Promise<TLSSocket> {
  const proxyUrl = getEnvProxyUrl();
  if (proxyUrl) {
    try {
      return await connectViaHttpProxy(proxyUrl, timeoutMs);
    } catch {
      // Fall back to direct TLS connection when proxy tunnel fails.
    }
  }
  return tlsConnect({
    host: EDGE_TTS_HOST,
    port: EDGE_TTS_PORT,
    servername: EDGE_TTS_HOST,
  });
}

function encodeWsFrame(opcode: number, payload: Uint8Array): Uint8Array {
  const mask = new Uint8Array(randomBytes(4));
  const len = payload.length;
  let hdr: Uint8Array;
  if (len < 126) {
    hdr = new Uint8Array(6);
    hdr[0] = 0x80 | opcode;
    hdr[1] = 0x80 | len;
    hdr.set(mask, 2);
  } else if (len < 65536) {
    hdr = new Uint8Array(8);
    hdr[0] = 0x80 | opcode;
    hdr[1] = 0x80 | 126;
    hdr[2] = (len >>> 8) & 0xff;
    hdr[3] = len & 0xff;
    hdr.set(mask, 4);
  } else {
    hdr = new Uint8Array(14);
    hdr[0] = 0x80 | opcode;
    hdr[1] = 0x80 | 127;
    new DataView(hdr.buffer).setBigUint64(2, BigInt(len), false);
    hdr.set(mask, 10);
  }
  const masked = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    masked[i] = (payload[i] ?? 0) ^ (mask[i & 3] ?? 0);
  }
  return concatBytes([hdr, masked]);
}

function findSequence(haystack: Uint8Array, needle: ReadonlyArray<number>): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

class EdgeHandshakeError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly dateHeader: string | null,
  ) {
    super(message);
  }
}

async function synthesizeEdgeOnce(
  chunk: string,
  params: { lang: string; voice: string; rate: FingertipTtsRate },
): Promise<ArrayBuffer> {
  const socket = await openEdgeTlsSocket(EDGE_TTS_TIMEOUT_MS);

  return new Promise<ArrayBuffer>((resolve, reject) => {
    const connId = toLowerHex(new Uint8Array(randomBytes(16)));
    const muid = toUpperHex(new Uint8Array(randomBytes(16)));
    const wsKey = encodeBase64(new Uint8Array(randomBytes(16)));
    const secMsGec = generateSecMsGecV2();
    const path = `${EDGE_TTS_PATH_PREFIX}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&ConnectionId=${connId}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;

    const reqLines = [
      `GET ${path} HTTP/1.1`,
      `Host: ${EDGE_TTS_HOST}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${wsKey}`,
      "Sec-WebSocket-Version: 13",
      "Pragma: no-cache",
      "Cache-Control: no-cache",
      `Origin: ${EDGE_TTS_ORIGIN}`,
      `User-Agent: ${EDGE_TTS_UA}`,
      "Accept-Language: en-US,en;q=0.9",
      `Cookie: muid=${muid};`,
      "",
      "",
    ];

    let settled = false;
    let upgraded = false;
    let rxBuf: Uint8Array = new Uint8Array(0);
    const audioParts: Uint8Array[] = [];
    let fragOpcode = 0;
    let fragParts: Uint8Array[] = [];

    const timer = setTimeout(() => {
      finish(new Error("Edge TTS timeout"));
    }, EDGE_TTS_TIMEOUT_MS);

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) {
        reject(err instanceof Error ? err : new Error(typeof err === "string" ? err : "Edge TTS error"));
        return;
      }
      const merged = concatBytes(audioParts);
      if (merged.byteLength === 0) {
        reject(new Error("Edge TTS returned empty audio"));
        return;
      }
      const copy = new Uint8Array(merged.byteLength);
      copy.set(merged);
      resolve(copy.buffer);
    };

    const writeHandshake = () => {
      if (settled) return;
      socket.write(reqLines.join("\r\n"));
    };

    if (socket.encrypted) {
      writeHandshake();
    } else {
      socket.once("secureConnect", writeHandshake);
    }

    socket.on("data", (rawChunk: Uint8Array) => {
      if (settled) return;
      const chunkBytes = new Uint8Array(rawChunk.buffer, rawChunk.byteOffset, rawChunk.byteLength);
      rxBuf = concatBytes([rxBuf, chunkBytes]);

      if (!upgraded) {
        const sep = findSequence(rxBuf, [13, 10, 13, 10]);
        if (sep < 0) return;

        const headerText = textDecoder.decode(rxBuf.subarray(0, sep));
        const lines = headerText.split("\r\n");
        const statusMatch = lines[0]?.match(/^HTTP\/\d\.\d\s+(\d+)/);
        const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
        if (statusCode !== 101) {
          const dateLine = lines.find((line) => /^date:/i.test(line));
          const dateHeader = dateLine ? dateLine.replace(/^date:\s*/i, "").trim() : null;
          finish(new EdgeHandshakeError(`Edge TTS handshake failed: HTTP ${statusCode}`, statusCode, dateHeader));
          return;
        }

        upgraded = true;
        rxBuf = rxBuf.subarray(sep + 4);

        const ts = new Date().toUTCString().replace("GMT", "GMT+0000 (Coordinated Universal Time)");
        const configMsg =
          `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}`;
        const reqId = toLowerHex(new Uint8Array(randomBytes(16)));
        const ssml = buildEdgeSsml(chunk, params);
        const ssmlMsg = `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`;

        socket.write(encodeWsFrame(0x1, textEncoder.encode(configMsg)));
        socket.write(encodeWsFrame(0x1, textEncoder.encode(ssmlMsg)));
      }

      while (rxBuf.length >= 2) {
        const b0 = rxBuf[0] ?? 0;
        const b1 = rxBuf[1] ?? 0;
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;

        if (len === 126) {
          if (rxBuf.length < 4) break;
          len = ((rxBuf[2] ?? 0) << 8) | (rxBuf[3] ?? 0);
          offset = 4;
        } else if (len === 127) {
          if (rxBuf.length < 10) break;
          const bigLen = new DataView(rxBuf.buffer, rxBuf.byteOffset, rxBuf.byteLength).getBigUint64(2, false);
          len = Number(bigLen);
          offset = 10;
        }

        const maskOffset = offset;
        if (masked) offset += 4;
        if (rxBuf.length < offset + len) break;

        let payload = rxBuf.subarray(offset, offset + len);
        if (masked) {
          const unmasked = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            unmasked[i] = (payload[i] ?? 0) ^ (rxBuf[maskOffset + (i & 3)] ?? 0);
          }
          payload = unmasked;
        }
        rxBuf = rxBuf.subarray(offset + len);

        if (opcode === 0x8) {
          finish();
          return;
        }
        if (opcode === 0x9) {
          socket.write(encodeWsFrame(0x0a, payload));
          continue;
        }
        if (opcode === 0x0a) {
          continue;
        }

        let fullPayload: Uint8Array = payload;
        let effectiveOpcode = opcode;
        if (opcode !== 0 && !fin) {
          fragOpcode = opcode;
          fragParts = [payload];
          continue;
        }
        if (opcode === 0) {
          fragParts.push(payload);
          if (!fin) continue;
          fullPayload = concatBytes(fragParts);
          effectiveOpcode = fragOpcode;
          fragParts = [];
        }

        if (effectiveOpcode === 0x1) {
          const text = textDecoder.decode(fullPayload);
          if (text.includes("Path:turn.end")) {
            try {
              socket.write(encodeWsFrame(0x8, new Uint8Array(0)));
            } catch {
              // Ignore socket write errors while closing.
            }
            finish();
            return;
          }
        } else if (effectiveOpcode === 0x2 && fullPayload.length >= 2) {
          const headerLen = ((fullPayload[0] ?? 0) << 8) | (fullPayload[1] ?? 0);
          if (2 + headerLen <= fullPayload.length) {
            const msgHeader = textDecoder.decode(fullPayload.subarray(2, 2 + headerLen));
            if (msgHeader.includes("Path:audio")) {
              const audioBytes = fullPayload.subarray(2 + headerLen);
              if (audioBytes.length > 0) {
                audioParts.push(audioBytes);
              }
            }
          }
        }
      }
    });

    socket.on("error", (err: Error) => finish(err));
    socket.on("end", () => finish());
    socket.on("close", () => finish());
  });
}

/**
 * Synthesizes MP3 audio bytes using Microsoft Edge Read Aloud v2 neural TTS with 403 clock-skew retry.
 */
export async function fetchEdgeTtsAudio(
  chunk: string,
  params: { lang: string; voice: string; rate: FingertipTtsRate },
): Promise<ArrayBuffer> {
  if (edgeTtsFetcherOverride) {
    return edgeTtsFetcherOverride(chunk, params);
  }
  try {
    return await synthesizeEdgeOnce(chunk, params);
  } catch (err) {
    if (err instanceof EdgeHandshakeError && err.statusCode === 403 && adjustEdgeClockSkewFromDateHeader(err.dateHeader)) {
      return synthesizeEdgeOnce(chunk, params);
    }
    throw err;
  }
}
