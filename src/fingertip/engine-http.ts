import type { RequestUrlParam, RequestUrlResponse } from "obsidian";
import { requestWithAbort, safeReadJson } from "../shared";

export type EngineErrorCode = "CANCEL" | "TIMEOUT" | "NETWORK" | "HTTP" | "BAD_RESPONSE" | "CONFIG";

/**
 * Structured error thrown by sentence translation engines for clean routing and user-facing messaging.
 */
export class SentenceEngineError extends Error {
  readonly code: EngineErrorCode;
  readonly status?: number;
  readonly bingStatus?: number;
  readonly serviceName?: string;
  readonly userFacing?: boolean;

  constructor(
    code: EngineErrorCode,
    message: string,
    opts?: { status?: number; bingStatus?: number; serviceName?: string; userFacing?: boolean },
  ) {
    super(message);
    this.name = "SentenceEngineError";
    this.code = code;
    this.status = opts?.status;
    this.bingStatus = opts?.bingStatus;
    this.serviceName = opts?.serviceName;
    this.userFacing = opts?.userFacing;
  }
}

export async function requestWithTimeout(
  params: RequestUrlParam,
  opts: { timeoutMs: number; signal?: AbortSignal; serviceName: string },
): Promise<RequestUrlResponse> {
  return requestWithAbort(params, {
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    onAbortError: () => new SentenceEngineError("CANCEL", "已取消", { serviceName: opts.serviceName }),
    onTimeoutError: () =>
      new SentenceEngineError("TIMEOUT", `${opts.serviceName}请求超时`, {
        serviceName: opts.serviceName,
      }),
    onNetworkError: () =>
      new SentenceEngineError("NETWORK", `网络连不上 ${opts.serviceName}`, {
        serviceName: opts.serviceName,
      }),
  });
}

export function parseJsonResponse(res: RequestUrlResponse, serviceName: string): unknown {
  const parsed = safeReadJson(res);
  if (!parsed.ok) {
    throw new SentenceEngineError("BAD_RESPONSE", `${serviceName}返回了无法识别的结果`, { serviceName });
  }
  return parsed.value;
}
