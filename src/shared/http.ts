import { requestUrl, type RequestUrlParam, type RequestUrlResponse } from "obsidian";
import { defaultClock, type Clock } from "./clock";

export const abortError = (): DOMException => new DOMException("已取消", "AbortError");

export interface RequestWithAbortOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  clock?: Clock;
  onAbortError?: () => Error;
  onTimeoutError?: () => Error;
  onNetworkError?: (cause: unknown) => Error;
}

/**
 * Safely reads `response.json` from Obsidian's RequestUrlResponse without throwing on non-JSON bodies.
 */
export function safeReadJson(response: Pick<RequestUrlResponse, "json">): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: response.json };
  } catch {
    return { ok: false };
  }
}

/**
 * Executes Obsidian's `requestUrl` with deterministic timeout and AbortSignal cancellation.
 */
export async function requestWithAbort(
  params: RequestUrlParam,
  options: RequestWithAbortOptions,
): Promise<RequestUrlResponse> {
  const {
    timeoutMs,
    signal,
    clock = defaultClock,
    onAbortError = abortError,
    onTimeoutError = () => new Error("请求超时，请稍后重试"),
    onNetworkError = () => new Error("无法连接服务，请检查地址和网络"),
  } = options;

  if (signal?.aborted) throw onAbortError();

  return await new Promise<RequestUrlResponse>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error, res?: RequestUrlResponse) => {
      if (settled) return;
      settled = true;
      clearTimer();
      signal?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(res!);
    };

    const onAbort = () => finish(onAbortError());
    const clearTimer = clock.set(() => finish(onTimeoutError()), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      Promise.resolve(requestUrl({ ...params, throw: false })).then(
        (res) => finish(undefined, res),
        (err) => finish(onNetworkError(err)),
      );
    } catch (err) {
      finish(onNetworkError(err));
    }
  });
}
