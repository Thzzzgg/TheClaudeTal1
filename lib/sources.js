'use strict';

/**
 * The 10 Japanese transmission areas and the public "でんき予報" CSV each TSO
 * publishes. Every URL here was verified live before being committed.
 *
 * Two areas serve a fixed filename that is overwritten in place (Tokyo, Chubu);
 * the other eight embed the JST date in the filename.
 *
 * Note on Kansai: the TSO also serves a fixed-name file at
 * /yamasou/juyo1_kansai.csv, but that file is NOT kept current -- it still
 * returns HTTP 200 with months-old data. Always use the dated filename below,
 * and rely on the freshness check in parser.js as the backstop.
 *
 * This file is platform-agnostic (no Node or Workers-only APIs) and is shared
 * by both deploy targets: server/ (Node/Express) and worker/ (Cloudflare
 * Workers).
 */

/**
 * Today's date in Asia/Tokyo as `yyyyMMdd`.
 *
 * The machine running this server is not necessarily in JST, and using local
 * time would build URLs for the wrong day (a 404, or worse, yesterday's data)
 * for up to several hours a day. Always resolve the date in Tokyo.
 */
function jstDateStamp(date = new Date()) {
  // en-CA gives ISO-ish `YYYY-MM-DD`, which is trivial to strip.
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return iso.replace(/-/g, '');
}

/** Today's date in Asia/Tokyo as `YYYY-MM-DD`, for comparing against CSV contents. */
function jstDateIso(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

const AREAS = [
  {
    id: '01',
    nameZh: '北海道',
    nameJa: '北海道',
    utility: '北海道電力ネットワーク',
    url: (d) => `https://denkiyoho.hepco.co.jp/area/data/juyo_01_${d}.csv`,
    site: 'https://denkiyoho.hepco.co.jp/',
  },
  {
    id: '02',
    nameZh: '東北',
    nameJa: '東北',
    utility: '東北電力ネットワーク',
    url: (d) => `https://setsuden.nw.tohoku-epco.co.jp/common/demand/juyo_02_${d}.csv`,
    site: 'https://setsuden.nw.tohoku-epco.co.jp/graph/',
  },
  {
    id: '03',
    nameZh: '東京',
    nameJa: '東京',
    utility: '東京電力パワーグリッド',
    url: () => 'https://www.tepco.co.jp/forecast/html/images/juyo-d1-j.csv',
    site: 'https://www.tepco.co.jp/forecast/',
  },
  {
    id: '04',
    nameZh: '中部',
    nameJa: '中部',
    utility: '中部電力パワーグリッド',
    url: () => 'https://powergrid.chuden.co.jp/denki_yoho_content_data/juyo_cepco003.csv',
    site: 'https://powergrid.chuden.co.jp/denkiyoho/',
  },
  {
    id: '05',
    nameZh: '北陸',
    nameJa: '北陸',
    utility: '北陸電力送配電',
    url: (d) => `https://www.rikuden.co.jp/nw/denki-yoho/csv/juyo_05_${d}.csv`,
    site: 'https://www.rikuden.co.jp/nw/denki-yoho/',
  },
  {
    id: '06',
    nameZh: '關西',
    nameJa: '関西',
    utility: '関西電力送配電',
    url: (d) => `https://www.kansai-td.co.jp/yamasou/juyo_06_${d}.csv`,
    site: 'https://www.kansai-td.co.jp/denkiyoho/',
  },
  {
    id: '07',
    nameZh: '中國',
    nameJa: '中国',
    utility: '中国電力ネットワーク',
    url: (d) => `https://www.energia.co.jp/nw/jukyuu/sys/juyo_07_${d}.csv`,
    site: 'https://www.energia.co.jp/nw/jukyuu/',
  },
  {
    id: '08',
    nameZh: '四國',
    nameJa: '四国',
    utility: '四国電力送配電',
    url: (d) => `https://www.yonden.co.jp/nw/denkiyoho/juyo_08_${d}.csv`,
    site: 'https://www.yonden.co.jp/nw/denkiyoho/',
  },
  {
    id: '09',
    nameZh: '九州',
    nameJa: '九州',
    utility: '九州電力送配電',
    url: (d) => `https://www.kyuden.co.jp/td_power_usages/csv/juyo-hourly-${d}.csv`,
    site: 'https://www.kyuden.co.jp/td_power_usages/pc.html',
  },
  {
    id: '10',
    nameZh: '沖繩',
    nameJa: '沖縄',
    utility: '沖縄電力',
    url: (d) => `https://www.okiden.co.jp/denki2/juyo_10_${d}.csv`,
    site: 'https://www.okiden.co.jp/denki2/',
  },
];

/** Resolve an area's CSV URL for the current JST day. */
function sourceUrlFor(area, date = new Date()) {
  return area.url(jstDateStamp(date));
}

module.exports = { AREAS, sourceUrlFor, jstDateStamp, jstDateIso };
