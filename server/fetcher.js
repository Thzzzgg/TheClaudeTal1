'use strict';

const { execFile } = require('child_process');
const { SourceError } = require('../lib/errors');

const TIMEOUT_MS = 10_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; jp-power-monitor/1.0)';

/**
 * Transport note -- why this shells out to curl instead of using fetch().
 *
 * kyuden.co.jp (Kyushu, area 09) sits behind Akamai, which rejects Node's
 * TLS/OpenSSL client with a 403 "Access Denied" for *every* path on the host,
 * including its own homepage and static JS. No combination of request headers
 * changes that -- it is a client-stack level block. curl (Schannel on Windows,
 * OpenSSL elsewhere) is accepted, as is any normal browser.
 *
 * The files themselves are public, unauthenticated, and linked directly from
 * each utility's own でんき予報 page. Nothing here forges a fingerprint or
 * defeats a challenge: it just uses a different ordinary HTTP client, honestly
 * identified, so that area 09 can be read at all.
 *
 * curl is present by default on Windows 10+, macOS, and most Linux distros.
 * If it is missing we fall back to fetch(), which serves the other nine areas
 * fine and lets Kyushu surface as an honest "數據取得失敗" rather than silently
 * degrading the whole dashboard.
 */
let curlUsable = true;

function fetchViaCurl(url) {
  return new Promise((resolve, reject) => {
    execFile(
      'curl',
      [
        '--silent',
        '--show-error',
        '--location',
        '--max-time', String(TIMEOUT_MS / 1000),
        '--user-agent', USER_AGENT,
        // Body goes to stdout; %{stderr} redirects the status code to stderr,
        // so the two never mix even though the body is binary (cp932).
        '--write-out', '%{stderr}%{http_code}',
        url,
      ],
      { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const trailer = stderr.toString('utf8').trim();
        const status = Number.parseInt(trailer.slice(-3), 10);

        if (err && err.code === 'ENOENT') {
          curlUsable = false;
          return reject(new SourceError('network', 'curl 不存在', { fallback: true }));
        }

        // curl writes `000` for http_code when the transfer never completed --
        // DNS failure, refused connection, TLS error, timeout. Those are
        // transport failures, not HTTP responses, so they must not be reported
        // as "HTTP 0".
        if (!Number.isFinite(status) || status === 0) {
          const reason = trailer
            .replace(/0{3}$/, '')
            .replace(/^curl:\s*/i, '')
            .replace(/\s+/g, ' ')
            .trim();
          return reject(
            new SourceError(
              'network',
              `連線失敗：${reason || (err && err.message) || '未知的連線錯誤'}`
            )
          );
        }

        resolve({ status, body: stdout });
      }
    );
  });
}

async function fetchViaNode(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetch(url, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/csv,text/plain,*/*' },
      });
    } catch (err) {
      const timedOut = err.name === 'AbortError';
      throw new SourceError(
        'network',
        timedOut ? `連線逾時（${TIMEOUT_MS / 1000} 秒）` : `連線失敗：${err.message}`
      );
    }
    const body = Buffer.from(await response.arrayBuffer());
    return { status: response.status, body };
  } finally {
    // Cleared only after the body is read, so a slow body still counts against
    // the timeout.
    clearTimeout(timer);
  }
}

/**
 * Fetch one utility's CSV and decode it.
 *
 * Encoding is forced to Shift_JIS (cp932) rather than read from the response.
 * The ten utilities send three different Content-Types for identically encoded
 * files -- `text/csv`, `text/plain; charset=shift_jis`, and
 * `application/octet-stream` -- so the header is not worth trusting. Node 18+
 * decodes shift_jis natively, so this needs no dependency.
 *
 * @throws {SourceError} kind `network`, `http`, or `parse`
 */
async function fetchCsv(url) {
  let result;
  if (curlUsable) {
    try {
      result = await fetchViaCurl(url);
    } catch (err) {
      if (!(err instanceof SourceError && err.detail && err.detail.fallback)) throw err;
      console.warn('[fetcher] curl 不可用，改用 Node fetch（九州區可能因 WAF 而失敗）');
      result = await fetchViaNode(url);
    }
  } else {
    result = await fetchViaNode(url);
  }

  if (result.status !== 200) {
    throw new SourceError('http', `來源回應 HTTP ${result.status}`, { status: result.status });
  }
  if (result.body.length === 0) {
    throw new SourceError('parse', '來源回傳空檔案');
  }

  return new TextDecoder('shift_jis').decode(result.body);
}

module.exports = { fetchCsv, TIMEOUT_MS };
