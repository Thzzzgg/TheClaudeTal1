/**
 * Static metadata shared by the map, the chart and the region list.
 *
 * Nothing here is measured data -- these are just names, colours and the
 * prefecture-to-area lookup. Every number shown in the UI comes from the API.
 */

/** Display order and names for the 10 transmission areas. */
export const AREA_ORDER = [
  { id: '01', nameZh: '北海道', nameJa: '北海道' },
  { id: '02', nameZh: '東北', nameJa: '東北' },
  { id: '03', nameZh: '東京', nameJa: '東京' },
  { id: '04', nameZh: '中部', nameJa: '中部' },
  { id: '05', nameZh: '北陸', nameJa: '北陸' },
  { id: '06', nameZh: '關西', nameJa: '関西' },
  { id: '07', nameZh: '中國', nameJa: '中国' },
  { id: '08', nameZh: '四國', nameJa: '四国' },
  { id: '09', nameZh: '九州', nameJa: '九州' },
  { id: '10', nameZh: '沖繩', nameJa: '沖縄' },
];

/**
 * JIS prefecture code (1-47, as `data-code` in the Geolonia SVG) -> area id.
 *
 * Three prefectures are approximations, because the real supply boundary cuts
 * below prefecture level while the map only goes down to prefectures:
 *   22 静岡 - east of the Fuji River is actually TEPCO (03); shown as Chubu
 *   24 三重 - the far south is actually Kansai (06); shown as Chubu
 *   18 福井 - the Reinan district is actually Kansai (06); shown as Hokuriku
 * Each is assigned to the utility serving the majority of the prefecture, and
 * the caveat is stated in the page footer.
 */
export const PREFECTURE_TO_AREA = {
  1: '01',
  2: '02', 3: '02', 4: '02', 5: '02', 6: '02', 7: '02', 15: '02', // 15 新潟 is Tohoku
  8: '03', 9: '03', 10: '03', 11: '03', 12: '03', 13: '03', 14: '03', 19: '03',
  20: '04', 21: '04', 22: '04', 23: '04', 24: '04',
  16: '05', 17: '05', 18: '05',
  25: '06', 26: '06', 27: '06', 28: '06', 29: '06', 30: '06',
  31: '07', 32: '07', 33: '07', 34: '07', 35: '07',
  36: '08', 37: '08', 38: '08', 39: '08',
  40: '09', 41: '09', 42: '09', 43: '09', 44: '09', 45: '09', 46: '09',
  47: '10',
};

/**
 * Usage-rate bands, following the official でんき予報 severity levels used by
 * the utilities themselves rather than thresholds invented for this project.
 */
export const BANDS = [
  { max: 90, key: 'stable', labelZh: '穩定', labelJa: '安定', color: '#2ea043' },
  { max: 95, key: 'tight', labelZh: '略為吃緊', labelJa: 'やや厳しい', color: '#d4a017' },
  { max: 97, key: 'severe', labelZh: '吃緊', labelJa: '厳しい', color: '#e06c2f' },
  { max: Infinity, key: 'critical', labelZh: '非常吃緊', labelJa: '非常に厳しい', color: '#da3633' },
];

export const NO_DATA_COLOR = '#3d444d';

/** Resolve a usage rate to its band. `null` means we have no rate to show. */
export function bandFor(rate) {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return null;
  return BANDS.find((b) => rate < b.max) || BANDS[BANDS.length - 1];
}

/** Colour for an area payload, including the explicit no-data colour. */
export function colorFor(area) {
  if (!area || area.status !== 'ok') return NO_DATA_COLOR;
  const band = bandFor(area.current && area.current.rate);
  return band ? band.color : NO_DATA_COLOR;
}

/** Human-readable explanation of an error kind. */
export const ERROR_KIND_LABEL = {
  network: '連線失敗',
  http: '來源回應錯誤',
  parse: '資料解析失敗',
  stale: '來源資料非本日',
};
