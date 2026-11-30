import { lookup } from "node:dns";
import type { LookupFunction } from "node:net";
import { Agent, fetch } from "undici";
import { validateNetworkTarget } from "./network-policy.js";

export class WebTargetError extends Error {}

const guardedLookup: LookupFunction = (host, options, callback) => {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const allowed = addresses.filter(({ address, family }) =>
      !validateNetworkTarget("http://" + (family === 6 ? "[" + address + "]" : address)));
    if (!allowed.length) return callback(new WebTargetError("不允许连接内网地址 " + host), "", 0);
    if (options.all) return callback(null, allowed);
    callback(null, allowed[0].address, allowed[0].family);
  });
};

const agent = new Agent({ connect: { lookup: guardedLookup } });
export const webUserAgent = "MediaKit/1.5.1";
const redirects = new Set([301, 302, 303, 307, 308]);
const maxBytes = 4 * 1024 * 1024;

export function checkWebTarget(url: URL) {
  const rejected = validateNetworkTarget(url.href);
  if (rejected || url.username || url.password) throw new WebTargetError(rejected || "网页 URL 不能包含用户名或密码");
}

export async function getWebResource(
  input: string,
  beforeRequest?: (url: URL) => void | Promise<void>,
  deadline?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(12000);
  const signal = deadline ? AbortSignal.any([timeout, deadline]) : timeout;
  let url = new URL(input);
  for (let hop = 0; hop <= 5; hop++) {
    checkWebTarget(url);
    await beforeRequest?.(url);
    let response;
    try {
      response = await fetch(url, {
        dispatcher: agent, redirect: "manual", signal,
        headers: { "user-agent": webUserAgent, accept: "text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9" },
      });
    } catch (error) {
      if (error instanceof Error && error.cause instanceof WebTargetError) throw error.cause;
      throw error;
    }
    if (redirects.has(response.status)) {
      const target = response.headers.get("location");
      await response.body?.cancel();
      if (!target) throw new Error("网页重定向缺少目标地址");
      url = new URL(target, url);
      continue;
    }

    const contentType = response.headers.get("content-type") ?? "";
    const type = contentType.split(";")[0].trim().toLowerCase();
    if (!response.ok || !response.body || (type && !/^(?:text\/(?:html|plain|markdown)|application\/xhtml\+xml)$/.test(type))) {
      await response.body?.cancel();
      return { url: url.href, status: response.status, type, data: undefined };
    }
    if (Number(response.headers.get("content-length")) > maxBytes) {
      await response.body.cancel();
      throw new Error("网页超过 4 MB");
    }
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > maxBytes) throw new Error("网页超过 4 MB");
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const charset = contentType.match(/charset\s*=\s*["']?([^;\s"']+)/i)?.[1];
    return { url: url.href, status: response.status, type, charset, data: Buffer.concat(chunks, bytes) };
  }
  throw new Error("网页重定向次数过多");
}
