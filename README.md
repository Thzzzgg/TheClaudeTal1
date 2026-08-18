# 全日本 10 大區域電力監控

以日本 10 個電力管轄區為單位的即時用電監控儀表板。所有數據皆直接抓取自各一般送配電事業者公開的「でんき予報」CSV，**沒有任何模擬資料、預設值或亂數**。

## 專案結構

```
lib/            平台無關的核心邏輯（server/ 與 worker/ 共用，不重複維護）
  sources.js      10 區 CSV URL 定義、JST 日期計算
  parser.js       でんき予報 CSV 位置式解析器
  errors.js       型別化的 SourceError

server/         Node + Express 版本（本機開發／傳統主機）
  fetcher.js      傳輸層：curl 子行程為主，Node fetch 為備援
  cache.js        記憶體內 Map，60 秒 TTL
  index.js        Express app + 靜態檔

worker/         Cloudflare Workers 版本（無伺服器）
  fetcher.js      傳輸層：純 Workers fetch()（無法呼叫子行程）
  cache.js        Workers KV，60 秒 TTL
  index.js        Workers fetch handler，只處理 /api/*

public/         前端靜態檔（兩種部署方式共用，原生 HTML/CSS/JS，無建置步驟）
  index.html      單一頁面骨架，兩種版面共用同一份 DOM
  theme.js        新／舊版面切換（在 <head> 同步執行，換掉 stylesheet 連結）
  styles-daylight.css  新版面（預設）
  styles.css      舊版面（深色監控台）
  app.js / map.js / chart.js / areas.js  資料、地圖、圖表
wrangler.jsonc  Cloudflare Workers 部署設定
```

兩種部署方式的差異**只在傳輸層與快取層**，因為 Cloudflare Workers 的 V8 isolate 沒有 `child_process`（不能叫子行程 curl）也沒有跨請求的常駐記憶體（不能用 `Map` 當快取）。CSV 解析、資料來源定義、錯誤分類等核心邏輯完全共用同一份 `lib/`，不會有兩套邏輯分岔的風險。

## 執行（本機 Node/Express）

```bash
npm install && npm start
```

開啟 <http://localhost:3000>。

## 版面：新版／舊版

右上角的「新版／舊版」按鈕可以直接對比兩種版面：

- **新版（預設）** — 參考 [godaylight.com](https://godaylight.com) 的視覺語彙：米白底色、
  大字級 display serif 數字、等寬大寫小標、小圓角白卡、淡紫色特色區塊與深色頁尾。
- **舊版** — 原本的深色監控台版面，完全保留未改。

兩者是**兩份各自獨立的 stylesheet**，`public/theme.js` 在 `<head>` 同步執行、
在第一次繪製前就把 `<link>` 換好，所以切換不會閃爍。選擇記在 `localStorage`
（key `jp-power-ui`）。

地圖填色、圖表線條與卡片色塊是用 attribute／inline style 畫的，沒辦法從 stylesheet
繼承，因此改成一律透過 CSS custom property 查色（`areas.js` 的 `cssColor()`）。
兩份 stylesheet 宣告同一組變數名稱（`--band-stable`、`--chart-five`、`--hatch-a`…），
同一份繪圖程式就能同時服務兩種配色。切換時會重新載入頁面，避免殘留舊配色的 inline style。

## 資料來源

10 家電力公司公開的「でんき予報」CSV。日期以 **Asia/Tokyo** 計算（`{d}` = `yyyyMMdd`）：

| 區域 | 事業者 | CSV |
|---|---|---|
| 01 北海道 | 北海道電力ネットワーク | `denkiyoho.hepco.co.jp/area/data/juyo_01_{d}.csv` |
| 02 東北 | 東北電力ネットワーク | `setsuden.nw.tohoku-epco.co.jp/common/demand/juyo_02_{d}.csv` |
| 03 東京 | 東京電力パワーグリッド | `www.tepco.co.jp/forecast/html/images/juyo-d1-j.csv` |
| 04 中部 | 中部電力パワーグリッド | `powergrid.chuden.co.jp/denki_yoho_content_data/juyo_cepco003.csv` |
| 05 北陸 | 北陸電力送配電 | `www.rikuden.co.jp/nw/denki-yoho/csv/juyo_05_{d}.csv` |
| 06 關西 | 関西電力送配電 | `www.kansai-td.co.jp/yamasou/juyo_06_{d}.csv` |
| 07 中國 | 中国電力ネットワーク | `www.energia.co.jp/nw/jukyuu/sys/juyo_07_{d}.csv` |
| 08 四國 | 四国電力送配電 | `www.yonden.co.jp/nw/denkiyoho/juyo_08_{d}.csv` |
| 09 九州 | 九州電力送配電 | `www.kyuden.co.jp/td_power_usages/csv/juyo-hourly-{d}.csv` |
| 10 沖繩 | 沖縄電力 | `www.okiden.co.jp/denki2/juyo_10_{d}.csv` |

## 沒有假資料的具體作法

- 抓取或解析失敗時，該區域在地圖上以**灰色斜線**呈現，卡片與詳情面板顯示「數據取得失敗」與失敗原因，並提供**該區專屬的重試按鈕**；其餘 9 區不受影響。
- **失敗結果不進快取**，按下重試一定會對來源重新發出請求。
- CSV 中的空值與字面 `0` 一律視為「尚無實績」轉為 `null`。曲線圖在 `null` 處**斷線**，不內插、不補 0。
- **新鮮度檢查**：解析後比對 CSV 內的日期是否為當日（JST），不符即判為 `stale` 並顯示「無即時資料」。這不是理論問題 —— 關西的固定檔名 `juyo1_kansai.csv` 會以 HTTP 200 回傳數月前的舊資料。
- 用電率直接採用電力公司公布的「使用率」欄位，**不自行計算**，使畫面數字與電力公司官網一致。

## 實作重點

**解析採「欄位位置」而非日文字串比對。** 10 家的檔案結構相同但標題文字不同（`予測値` / `予想値`、`供給力` / `供給力想定値`、全形與半形數字、九州與沖繩還有括號不對稱的 typo）。檔案為空行分隔的區塊，其中有兩個 `DATE,TIME,…` 表：第一個 24 筆整點值、第二個 288 筆 5 分鐘值。

**編碼強制 cp932。** 10 家送出三種不同的 `Content-Type`（`text/csv`、`text/plain; charset=shift_jis`、`application/octet-stream`），標頭不可信。

**傳輸層使用 curl（僅 Node/Express 版）。** `kyuden.co.jp`（九州）由 Akamai 擋掉 Node 的 TLS 客戶端，整個網域一律回 403，改任何請求標頭都無效；curl 與一般瀏覽器則正常。這些檔案本身是公開、免驗證、且由各公司自己的頁面直接連結的。若系統上沒有 curl，會自動改用 Node `fetch`，此時其餘 9 區正常，九州會誠實顯示取得失敗。

Cloudflare Workers 版本沒有子行程可用，`worker/fetcher.js` 純用 `fetch()`。實測結果：**Cloudflare 自己的出口網路沒有被 Akamai 擋**，九州區在 Workers 上 10/10 正常，不需要任何 workaround —— 這點只有實際部署到 Cloudflare 的邊緣節點才能驗證，本機無法模擬。

**指標定義**
- 即時用電量 = 5 分鐘區塊中最後一筆有實績的值
- 最大供給量／用電率 = 整點區塊中**最後一筆有實績**那列的供給力與使用率（未來時段的列帶的是預測值，因此以「有實績」定位當下）
- 兩者時間戳皆顯示在畫面上，因為粒度不同

## 部署到 Cloudflare Workers

架構：`worker/index.js` 只處理 `/api/*`；`public/` 底下的靜態檔（`index.html`、`theme.js`、`app.js`、`map.js`、`chart.js`、`areas.js`、`japan-map.svg`、`styles-daylight.css`、`styles.css`）由 Cloudflare 的 Static Assets 直接吐，**完全不經過 Worker**，這由 `wrangler.jsonc` 的 `assets.run_worker_first: ["/api/*"]` 設定，不是程式碼判斷。60 秒快取用 **Workers KV**（`worker/cache.js`），取代 Node 版的記憶體 `Map`。

### 步驟

**1. 安裝依賴（已包含 wrangler CLI）**

```bash
npm install
```

**2. 登入 Cloudflare 帳號**

```bash
npx wrangler login
```

會開瀏覽器要求你登入並授權 —— 這一步會實際存取你的 Cloudflare 帳號，需要你自己完成登入與授權動作。

**3. 建立 KV namespace（給 60 秒快取用）**

```bash
npx wrangler kv namespace create AREA_CACHE
```

指令執行後會印出一個 `id`，把它填進專案根目錄的 [`wrangler.jsonc`](wrangler.jsonc) 裡 `kv_namespaces[0].id` 欄位（取代 `REPLACE_WITH_KV_NAMESPACE_ID`）。**這一步是實際在你的 Cloudflare 帳號建立資源**，會佔用 Workers KV 的 namespace 額度（免費方案通常足夠）。

**4. 本機模擬測試（強烈建議部署前先做）**

```bash
npm run worker:dev
```

開啟 <http://localhost:8787>，行為應與 `npm start` 的 Node 版一致。這一步在你自己機器上執行 `wrangler dev`，會用本機模擬的 Workers 環境對外發出真實請求抓取 10 家電力公司的 CSV（不會佔用你 Cloudflare 帳號的任何配額），可以在部署前確認 10 區都正常、九州也沒問題。

**5. 部署**

```bash
npm run deploy
```

也就是 `wrangler deploy`。這會把 Worker 程式碼與 `public/` 靜態檔一起上傳到你的 Cloudflare 帳號並上線，**是會實際影響你帳號、產生對外服務的動作**，執行前請確認你要部署。完成後終端機會印出類似 `https://jp-power-monitor.<你的 subdomain>.workers.dev` 的網址，就是正式站台。

**6.（選用）掛自訂網域**

若要用自己的網域而非 `workers.dev` 子網域，網域需先加入你的 Cloudflare 帳號（DNS 由 Cloudflare 代管），接著在 Cloudflare Dashboard → Workers & Pages → 選這個 Worker → Settings → Domains & Routes 新增你的網域，或用：

```bash
npx wrangler deploy --routes "yourdomain.com/*"
```

這一步同樣會修改你 Cloudflare 帳號的 DNS／路由設定，屬於會影響正式服務的變更。

### 已知限制與取捨（值得知道，不是必須現在解決）

- **Workers CPU 時間**：免費方案每次請求 CPU 時間上限 10ms。`/api/areas` 一次要平行抓取並解析 10 份 CSV，實測在本機 `wrangler dev` 模擬環境下正常跑完，但正式環境的 CPU 計時只算真正執行運算的時間（等待外部 fetch 回應不算），10 份約 8KB 的 CSV 逐行解析預期在額度內；如果之後發現偶發超時，可升級 Workers 付費方案（CPU 上限提高到 30 秒）來排除疑慮。
- **KV 為最終一致性**：不同邊緣節點的快取可能有數十秒落差，對「每 5 分鐘更新一次、顯示到分鐘」的儀表板而言可忽略，最壞情況只是鄰近節點各自重新抓了一次來源，不影響資料正確性（仍是真實資料，只是快取沒共享成功）。
- **地圖授權標註**：`public/` 內容原封不動搬到 Workers Assets，頁尾的 GFDL 出處標註與 10 個電力公司來源連結都會照常顯示。

## API

- `GET /api/areas` — 10 區。**集合層永遠回 200**，單區成敗放在各自的 `status`。
- `GET /api/areas/:id` — 單區。
- 兩者支援 `?refresh=1` 略過快取（重試按鈕使用）。

後端每區快取 60 秒（來源約每 5 分鐘更新），前端每 5 分鐘自動更新。

## 地圖

[Geolonia / japanese-prefectures](https://github.com/geolonia/japanese-prefectures) 的 47 都道府縣 SVG，衍生自 Wikipedia「日本地図.svg」，授權 **GFDL**（頁尾已標註出處）。

區域標籤以各區多邊形的**面積加權重心**定位，而非外接矩形中心 —— 鹿兒島的群組包含奄美群島，其外接矩形幾乎縱貫整張地圖，會把「九州」標籤拉到九州以北的海上。

地圖以都道府縣為最小著色單位，但實際供電界線切在縣以下。靜岡縣富士川以東實屬東京電力管內、三重縣南端與福井縣嶺南實屬關西電力管內，本圖分別歸入中部、中部、北陸，屬近似呈現（頁尾亦有說明）。
