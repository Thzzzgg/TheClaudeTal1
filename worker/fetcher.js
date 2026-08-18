/**
 * Cloudflare Workers transport for the でんき予報 CSVs.
 *
 * Unlike server/fetcher.js (the Node/Express build), this cannot shell out to
 * curl -- Workers run in a V8 isolate with no `child_process`, no subprocess of
 * any kind. This is fetch()-only.
 *
 * That actually may resolve the one problem the Node build worked around:
 * kyuden.co.jp (Kyushu, area 09) sits behind Akamai, which fingerprints and
 * blocks Node's OpenSSL/undici TLS client for the entire host. A Worker's
 * outbound fetch() goes out over Cloudflare's own network and TLS stack --
 * a different fingerprint -- so it is plausible Akamai lets it through where
 * Node was refused. This has NOT been verified against production traffic
 * (there is no way to test Cloudflare's real edge egress before deploying).
 * If Kyushu is still blocked after deploying, it will surface exactly like any
 * other source failure: the area shows "數據取得失敗" with the HTTP status,
 * the other nine areas are unaffected, and the retry button re-attempts it.
 * Nothing silently degrades.
 */

import { SourceError } from '../lib/errors.js';

const TIMEOUT_MS = 10_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; jp-power-monitor/1.0)';

/**
 * Fetch one utility's CSV and decode it.
 *
 * Encoding is forced to Shift_JIS (cp932) rather than read from the response.
 * The ten utilities send three different Content-Types for identically encoded
 * files -- `text/csv`, `text/plain; charset=shift_jis`, and
 * `application/octet-stream` -- so the header is not worth trusting. The
 * Workers runtime's TextDecoder supports shift_jis directly; no dependency
 * needed. (Requires a recent `compatibility_date` in wrangler config -- see
 * README for the exact date this depends on.)
 *
 * @throws {SourceError} kind `network`, `http`, or `parse`
 */
export async function fetchCsv(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response;
  try {
    try {
      response = await fetch(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/csv,text/plain,*/*' },
        // Workers caches subrequests by default; the 60s KV cache layer above
        // this is the single source of truth for freshness, so bypass any
        // intermediate HTTP cache here.
        cf: { cacheTtl: 0, cacheEverything: false },
      });
    } catch (err) {
      const timedOut = err.name === 'AbortError';
      throw new SourceError(
        'network',
        timedOut ? `連線逾時（${TIMEOUT_MS / 1000} 秒）` : `連線失敗：${err.message}`
      );
    }

    if (!response.ok) {
      throw new SourceError('http', `來源回應 HTTP ${response.status}`, {
        status: response.status,
      });
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new SourceError('parse', '來源回傳空檔案');
    }

    return new TextDecoder('shift_jis').decode(buffer);
  } finally {
    clearTimeout(timer);
  }
}
