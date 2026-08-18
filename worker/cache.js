/**
 * Per-area cache backed by Workers KV.
 *
 * Same 60s TTL and same rule as the Node build's in-memory cache (server/
 * cache.js): only successes are stored, so pressing Retry always issues a real
 * request rather than replaying a cached failure. The difference is that a
 * Worker has no persistent process memory between invocations -- each request
 * may land on a different edge location -- so the cache has to live in KV
 * instead of a plain Map.
 *
 * KV is eventually consistent across Cloudflare's edge: a write in one
 * location can take up to ~60s to be visible everywhere else. For a value
 * that itself expires after 60s and is displayed as "current to within a few
 * minutes", that lag is immaterial -- worst case, two nearby edge locations
 * independently re-fetch the same CSV instead of sharing one cached copy.
 */

const TTL_SECONDS = 60;

function keyFor(areaId) {
  return `area:${areaId}`;
}

/** @returns {Promise<object|null>} */
export async function get(env, areaId) {
  const raw = await env.AREA_CACHE.get(keyFor(areaId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    // Corrupt or unexpected entry -- treat as a miss rather than surfacing a
    // decode error to the user for what should be an invisible cache layer.
    return null;
  }
}

export async function set(env, areaId, value) {
  await env.AREA_CACHE.put(keyFor(areaId), JSON.stringify(value), {
    expirationTtl: TTL_SECONDS,
  });
}

export { TTL_SECONDS };
