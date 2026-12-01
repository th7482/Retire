# 退休投資

記錄每月退休投資金額與帳戶市值的 iPhone 網頁 App（PWA）。以蒙地卡羅模擬畫出預測區間（P10–P90），對照你的實際市值，並比較 60 歲與 65 歲退休所需的每月投入。無外部相依、無需建置，資料只存在你手機的 localStorage。

## 部署到 GitHub Pages

1. 把本資料夾內容推到 GitHub 儲存庫（例如 `Retire`）的 `main` 分支根目錄。
2. 到儲存庫 Settings → Pages → Build and deployment → Source 選 Deploy from branch，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
3. 幾分鐘後即可開啟 `https://<帳號>.github.io/Retire/`。所有路徑皆為相對路徑，可放在任何子路徑。

## 安裝到 iPhone

用 Safari 開啟網址 → 點「分享」→「加入主畫面」。之後從主畫面圖示開啟，第一次載入後可離線使用。

## 更新

1. 修改檔案。
2. 把 `sw.js` 裡的 `CACHE`（如 `retire-v1`）版本號加 1。
3. commit 並 push。
4. 在 iPhone 上完全關閉 App 後重新開啟（必要時再開一次）即可載入新版。

## 每日收盤價

`.github/workflows/prices.yml`（「更新收盤價」）在台北時間週一至週五 14:40 與 16:10 自動執行 `scripts/fetch_prices.py`，依序嘗試證交所、櫃買中心、Yahoo 取得 `tickers.json` 內各代號的收盤價，寫入 `prices.json` 並自動 commit。App 開啟時讀取 `prices.json`，搭配「設定 → 持有股數」計算今日市值，並自動帶入「記一筆」的帳戶市值。

- 手動執行：GitHub 儲存庫 Actions → 更新收盤價 → Run workflow。
- 更改追蹤的代號：編輯 `tickers.json`（例如 `["009826", "00865B"]`）後 push。
- 抓取失敗的代號會沿用 `prices.json` 內舊資料；離線時 App 顯示上次取得的收盤價。

## 自動推算持股

券商每月定期定額（預設每月 10 日，遇假日順延到下一個交易日）買進後，App 會依 `history.json` 的每日收盤價自動推算：股數 = floor((金額 − 手續費) ÷ 收盤價)，手續費 = max(最低手續費, 四捨五入(金額 × 費率 × 折扣))。推算持股 = 「核對持股」股數 + 之後每次推算的買進；每個扣款月份也會自動新增一筆標示「自動」的紀錄（手動紀錄不會被覆蓋，編輯自動紀錄後即視為手動）。

推算與券商實際成交會有些微誤差（成交價、零股、費用），建議偶爾打開券商 App，到「設定 → 核對持股」輸入實際庫存並儲存，之後會從該股數繼續推算；超過 90 天未核對會提醒。`history.json` 由 GitHub Actions 與 `prices.json` 一起更新，資料不足時會自動回補近 4 個月（證交所上市代號）。

## 備份建議

資料只存在這支手機的瀏覽器儲存空間，清除網站資料、換手機或刪除主畫面 App 都可能遺失。請到「設定 → 匯出備份」，用分享選單存到「檔案」或 iCloud，建議每月記完後備份一次。換機時用「匯入備份」還原。

## 檔案結構

- `index.html`：頁面骨架（四個分頁）
- `style.css`：樣式（淺色／深色模式）
- `app.js`：介面、儲存、備份
- `model.js`：純函式模型（模擬、百分位、重新預測、情境比較）
- `tickers.json`、`prices.json`、`history.json`、`scripts/fetch_prices.py`：每日收盤價（`scripts/test_fetch_prices.py` 為離線單元測試）
- `sw.js`：離線快取（Service Worker）
- `manifest.webmanifest`：PWA 設定
- `make_icons.py`：產生圖示（需 Pillow），輸出 `icon-180/192/512.png`
- `.nojekyll`：讓 GitHub Pages 不經 Jekyll 處理

## 注意

模型結果為估算，不保證報酬，也不是投資建議。
