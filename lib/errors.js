'use strict';

/**
 * A failure to obtain real data from an upstream TSO.
 *
 * `kind` is what the UI keys off to explain the failure to the user:
 *   network - DNS / TCP / TLS failure, or our 10s timeout fired
 *   http    - reached the server but it did not answer 200
 *   parse   - got bytes, but they are not a usable でんき予報 CSV
 *   stale   - parsed fine, but the data is not for today (JST)
 *
 * There is deliberately no "fall back to a default" path anywhere that throws
 * this: an area with no real data must render as having no data.
 *
 * Platform-agnostic; shared by server/ (Node/Express) and worker/ (Cloudflare
 * Workers).
 */
class SourceError extends Error {
  constructor(kind, message, detail) {
    super(message);
    this.name = 'SourceError';
    this.kind = kind;
    this.detail = detail;
  }
}

module.exports = { SourceError };
