'use strict';

const { SourceError } = require('./errors');

/**
 * Parser for the "でんき予報" CSV shared by all 10 Japanese TSOs.
 *
 * The 10 utilities publish the same *structure* but not the same *labels*:
 * 予測値 vs 予想値, 供給力 vs 供給力想定値, full- vs half-width digits, and a
 * couple of unbalanced parentheses (Kyushu, Okinawa). So every value here is
 * read by column index and never by matching Japanese header text.
 *
 * File layout: blank-line separated blocks, containing exactly two
 * `DATE,TIME,...` tables --
 *   table 1: 24 hourly rows   -> date, time, actual, forecast, rate%, supply
 *   table 2: 288 5-minute rows -> date, time, actual, (solar, wind, ... vary)
 *
 * Columns past index 5 (hourly) / index 2 (5-minute) differ per utility and
 * are ignored.
 *
 * Platform-agnostic (pure string parsing, no Node or Workers-only APIs);
 * shared by server/ (Node/Express) and worker/ (Cloudflare Workers).
 */

const DATA_ROW = /^\d{4}\/\d{1,2}\/\d{1,2},/;

/**
 * Read a numeric cell.
 *
 * Both an empty cell and a literal `0` mean "no measurement yet" in these
 * files -- Kansai in particular writes `0` into the actual-demand column for
 * every hour still in the future. Neither is a real reading of zero, and
 * carrying them through as 0 would draw a demand curve that plunges to the
 * floor for the rest of the day. Both become null.
 */
function readNumber(cell) {
  if (cell === undefined) return null;
  const trimmed = cell.trim();
  if (trimmed === '' || trimmed === '-') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value === 0) return null;
  return value;
}

/** `2026/8/17` -> `2026-08-17`. Returns null if the token is not a date. */
function normalizeDate(cell) {
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec((cell || '').trim());
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

/** `9:05` -> 545 (minutes since midnight). Returns null if unparseable. */
function toMinutes(cell) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((cell || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** The leading `2026/8/17 11:45 UPDATE` line, as reported by the utility. */
function readUpdateLine(line) {
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/.exec((line || '').trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  return {
    date: `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`,
    time: `${h.padStart(2, '0')}:${mi}`,
  };
}

/**
 * Collect consecutive data rows starting at `from`, stopping at the first line
 * that is not a `YYYY/M/D,...` row.
 *
 * These files pad unused blocks with lines like `,,,,,` and separate blocks
 * with blank lines, so "stop at the first non-data row" is the reliable rule.
 * Line numbers are NOT hardcoded -- they happen to be identical across all ten
 * utilities today, but that is not a guarantee worth depending on.
 */
function collectRows(lines, from) {
  const rows = [];
  for (let i = from; i < lines.length; i++) {
    const line = lines[i];
    if (!DATA_ROW.test(line)) break;
    rows.push(line.split(','));
  }
  return rows;
}

/**
 * Parse a でんき予報 CSV.
 *
 * @param {string} text  cp932-decoded file contents
 * @param {string} expectedDateIso  today in Asia/Tokyo, `YYYY-MM-DD`
 * @throws {SourceError} kind `parse` or `stale`
 */
function parseDenkiYoho(text, expectedDateIso) {
  const lines = text.split(/\r?\n/);

  const tableStarts = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('DATE,TIME,')) tableStarts.push(i);
  }
  if (tableStarts.length < 2) {
    throw new SourceError(
      'parse',
      `CSV 結構不符預期：找到 ${tableStarts.length} 個 DATE,TIME 區塊（應為 2 個）`
    );
  }

  const hourly = collectRows(lines, tableStarts[0] + 1)
    .map((cols) => ({
      date: normalizeDate(cols[0]),
      time: (cols[1] || '').trim(),
      minutes: toMinutes(cols[1]),
      actual: readNumber(cols[2]),
      forecast: readNumber(cols[3]),
      rate: readNumber(cols[4]),
      supply: readNumber(cols[5]),
    }))
    .filter((row) => row.minutes !== null);

  const fiveMin = collectRows(lines, tableStarts[1] + 1)
    .map((cols) => ({
      date: normalizeDate(cols[0]),
      time: (cols[1] || '').trim(),
      minutes: toMinutes(cols[1]),
      actual: readNumber(cols[2]),
    }))
    .filter((row) => row.minutes !== null);

  if (hourly.length === 0 && fiveMin.length === 0) {
    throw new SourceError('parse', 'CSV 中沒有任何可解析的資料列');
  }

  // Trust the date on the data rows over the UPDATE header line.
  const dataDate = (hourly[0] && hourly[0].date) || (fiveMin[0] && fiveMin[0].date);
  if (!dataDate) {
    throw new SourceError('parse', '無法從資料列判讀日期');
  }
  if (dataDate !== expectedDateIso) {
    // HTTP 200 does not mean the file is current. Kansai's fixed-name file
    // served months-old data this way. Old numbers must never be presented
    // as live ones.
    throw new SourceError(
      'stale',
      `來源提供的是 ${dataDate} 的資料，非本日（${expectedDateIso} JST）`,
      { dataDate, expectedDateIso }
    );
  }

  // Instantaneous demand: newest 5-minute reading that actually exists.
  let latestFiveMin = null;
  for (let i = fiveMin.length - 1; i >= 0; i--) {
    if (fiveMin[i].actual !== null) {
      latestFiveMin = fiveMin[i];
      break;
    }
  }

  // Supply capacity and usage rate come from the newest hourly row that has a
  // real measurement. Rows for future hours carry forecast rate/supply, so
  // keying off "has an actual reading" is what pins us to the present.
  let latestHourly = null;
  for (let i = hourly.length - 1; i >= 0; i--) {
    if (hourly[i].actual !== null) {
      latestHourly = hourly[i];
      break;
    }
  }

  if (!latestFiveMin && !latestHourly) {
    throw new SourceError('parse', '本日尚無任何實績資料');
  }

  return {
    updatedAt: readUpdateLine(lines[0]),
    dataDate,
    hourly,
    fiveMin,
    current: {
      // Prefer the 5-minute series for "right now"; fall back to the hourly
      // actual in the brief window before the first 5-minute value lands.
      usage: latestFiveMin ? latestFiveMin.actual : latestHourly.actual,
      usageAt: latestFiveMin ? latestFiveMin.time : latestHourly.time,
      usageGranularity: latestFiveMin ? '5min' : 'hourly',
      // Published by the utility -- not recomputed from usage/supply, so the
      // figure on screen matches the figure on the utility's own site.
      supply: latestHourly ? latestHourly.supply : null,
      rate: latestHourly ? latestHourly.rate : null,
      rateAt: latestHourly ? latestHourly.time : null,
    },
  };
}

module.exports = { parseDenkiYoho, readNumber, normalizeDate, toMinutes };
