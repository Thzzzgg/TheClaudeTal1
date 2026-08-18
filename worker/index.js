/**
 * Cloudflare Workers entry point.
 *
 * Handles `/api/*` only -- everything else (index.html, styles.css, app.js,
 * map.js, chart.js, areas.js, japan-map.svg) is served straight out of the
 * `public/` directory by Cloudflare's static-assets layer without ever
 * reaching this script. That routing split is configured in wrangler.jsonc
 * via `assets.run_worker_first: ["/api/*"]`, not in code here.
 *
 * This mirrors server/index.js (the Node/Express build) route-for-route; the
 * two differ only in transport (worker/fetcher.js has no curl fallback) and
 * cache backend (Workers KV instead of an in-memory Map), both because a
 * Workers isolate has neither a subprocess API nor a persistent process.
 */

import { AREAS, sourceUrlFor, jstDateIso } from '../lib/sources.js';
import { parseDenkiYoho } from '../lib/parser.js';
import { SourceError } from '../lib/errors.js';
import { fetchCsv } from './fetcher.js';
import * as cache from './cache.js';

function jsonResponse(body, init) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/**
 * Load one area's live data.
 *
 * Never throws and never substitutes placeholder values: an area that cannot
 * be fetched or parsed comes back with `status: "error"` and the reason, which
 * the UI renders as an explicit failure.
 */
async function loadArea(env, area, { refresh = false } = {}) {
  const url = sourceUrlFor(area);
  const identity = {
    id: area.id,
    nameZh: area.nameZh,
    nameJa: area.nameJa,
    utility: area.utility,
    site: area.site,
    sourceUrl: url,
  };

  if (!refresh) {
    const hit = await cache.get(env, area.id);
    if (hit) return { ...hit, cachedAt: hit.fetchedAt };
  }

  try {
    const text = await fetchCsv(url);
    const parsed = parseDenkiYoho(text, jstDateIso());

    const payload = {
      ...identity,
      status: 'ok',
      fetchedAt: new Date().toISOString(),
      sourceUpdatedAt: parsed.updatedAt,
      dataDate: parsed.dataDate,
      current: parsed.current,
      hourly: parsed.hourly,
      fiveMin: parsed.fiveMin,
    };

    await cache.set(env, area.id, payload);
    return { ...payload, cachedAt: null };
  } catch (err) {
    const isSourceError = err instanceof SourceError;
    if (!isSourceError) {
      console.error(`[${area.id} ${area.nameZh}] unexpected error:`, err);
    }
    // Deliberately not cached, and deliberately not backfilled from a previous
    // successful response -- showing the last known numbers as if they were
    // current is the failure mode this project exists to avoid.
    return {
      ...identity,
      status: 'error',
      errorKind: isSourceError ? err.kind : 'parse',
      message: isSourceError ? err.message : `未預期的錯誤：${err.message}`,
      attemptedAt: new Date().toISOString(),
    };
  }
}

async function handleAreas(request, env) {
  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh') === '1';
  // All ten in parallel; one area's failure must not affect the other nine.
  const areas = await Promise.all(AREAS.map((area) => loadArea(env, area, { refresh })));

  return jsonResponse({
    jstDate: jstDateIso(),
    servedAt: new Date().toISOString(),
    okCount: areas.filter((a) => a.status === 'ok').length,
    areas,
  });
}

async function handleOneArea(request, env, id) {
  const area = AREAS.find((a) => a.id === id);
  if (!area) {
    return jsonResponse({ error: `未知的區域代碼：${id}` }, { status: 404 });
  }
  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh') === '1';
  const result = await loadArea(env, area, { refresh });

  return jsonResponse({ jstDate: jstDateIso(), servedAt: new Date().toISOString(), area: result });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/areas') return handleAreas(request, env);

    const areaMatch = /^\/api\/areas\/(\d{2})$/.exec(pathname);
    if (areaMatch) return handleOneArea(request, env, areaMatch[1]);

    // Reachable only if this Worker is invoked outside the configured
    // run_worker_first routes (e.g. a misconfigured deploy) -- static assets
    // normally never reach this script at all.
    return jsonResponse({ error: 'Not found' }, { status: 404 });
  },
};
