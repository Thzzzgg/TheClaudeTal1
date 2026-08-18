'use strict';

const TTL_MS = 60_000;

/**
 * Per-area TTL cache.
 *
 * The utilities refresh their CSVs roughly every 5 minutes, so a 60s TTL keeps
 * the dashboard current while keeping our request rate against their sites low
 * regardless of how many browsers are watching.
 *
 * Only successes are stored. A failure is never cached, so pressing Retry
 * always results in a real request to the utility rather than replaying the
 * error we already showed.
 */
const store = new Map();

function get(key) {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > TTL_MS) {
    store.delete(key);
    return null;
  }
  return entry;
}

function set(key, value) {
  store.set(key, { value, storedAt: Date.now() });
}

function clear(key) {
  if (key === undefined) store.clear();
  else store.delete(key);
}

module.exports = { get, set, clear, TTL_MS };
