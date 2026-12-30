# 餐飲/酒吧網站 Template（第一版，2026-12-28）

由實際營運網站抽取成模版：首頁、訂位（含暫停/公休/額滿開關）、菜單（foods/drinks/cocktails）、環境、FAQ、menu、order 共九頁，GitHub Pages 免費托管。

## 新店套用流程
1. 複製 `site-config.example.json` 為 `site-config.json`，改成自己店的資料（店名、地址、電話、社群、GA4、訂位後端網址、LIFF ID）。
2. 執行 `python3 generate.py site-config.json`，產出在 `output/`。
3. 把 `output/` 加 `booking-config.json` 推到自己的 GitHub Pages repo。
4. 換照片：`assets/logo.png`、`assets/og-image.jpg`，並在設定檔對應欄位改路徑。
5. 訂位後端：部署 Google Apps Script（範本與教學待補，見盤點文件），把 Web App 網址填回 `booking.apiUrl` 重新產生。

## 訂位開關
改 `booking-config.json` 即可，不需重新產生網站：
- `paused: true` 全站暫停訂位
- `closedDates` 公休/包場日、`fullDates` 整日額滿、`fullSlots` 指定時段額滿

## 目前範圍與未完
- 已抽：九頁店家資料佔位符（index 54、booking 38、FAQ 69、cocktails 48、drinks 42、environment 44、foods 43、menu 22、order 24），範例店產生驗證九頁零殘留 案例店 字樣、零未替換佔位符。照片路徑統一改 assets/shop-*，新店換圖同名覆蓋即可。
- 菜單已資料化（2026-12-30）：foods 6 分類 18 品項、drinks 10 分類 76 品項抽到 menu-data.json（分類標題/介紹/品名/圖片/文案行），generate.py 渲染回頁面；新店改 menu-data.json 即可換整份菜單。cocktails.html 是調酒指南文案頁，內容仍需逐頁改寫。
- 未抽：品牌色在 site-config.json 的 theme 區，generate.py 自動套用。後端範本在 backend/Code.gs，LINE 與部署步驟見 LINE與後端設定說明.md；sitemap/robots/llms.txt 由 generate.py 自動產生。
- 驗證方式：`python3 generate.py site-config.example.json` 後檢查 output/ 無 `{{` 殘留。
