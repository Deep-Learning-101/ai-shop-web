# LINE 與訂位後端設定說明

新店快速上線的第三層：訂位後端（Google Apps Script）＋ LINE 通知。
全部用店家自己的帳號，免費額度足夠一般餐廳訂位量。
順序照做：先 LINE 官方帳號，再後端，最後回填網站設定。

## 一、LINE 官方帳號（約 15 分鐘）

1. 到 LINE Official Account Manager（manager.line.biz）用店家 LINE 帳號登入，
   建立官方帳號，填店名、類別（餐廳）、聯絡資訊。
2. 進階設定開啟 Messaging API，會自動連到 LINE Developers 建立 channel。
   注意：一個官方帳號只能連一個 Messaging API channel，連了就不能換。
3. 到 LINE Developers Console（developers.line.biz），進該 channel：
   - Messaging API 分頁 → Channel access token → Issue，取得長效 token。
     這串就是後端程式的 `LINE_CHANNEL_ACCESS_TOKEN`，不要公開、不要貼到網站。
   - 把官方帳號加為好友，並關閉「自動回應訊息」與「加入好友的歡迎訊息」
     以外的干擾設定（在 Official Account Manager 的回應設定）。

## 二、取得管理員 User ID（約 5 分鐘）

LINE 推播要知道推給誰，`ADMIN_USER_ID` 是店家管理員個人的 User ID（U 開頭 33 碼）。

1. LINE Developers Console → channel → Basic settings，最下方
   「Your user ID」就是登入者本人的 ID。用店家管理員帳號登入取得。
2. 若要推到群組：把官方帳號拉進店家群組，群組 ID 要透過 webhook 事件取得，
   進階做法，v1 先推管理員個人即可。

## 三、LIFF 訂位頁（選配，約 10 分鐘）

讓客人在 LINE 聊天室內直接開訂位頁。

1. LINE Developers Console → 同一 provider 下建 LINE Login channel
   （LIFF 掛在 LINE Login channel，不是 Messaging API channel）。
2. LIFF 分頁 → Add：名稱填「線上訂位」、Size 選 Full、
   Endpoint URL 填網站訂位頁網址（如 https://店家網域/booking.html）。
3. 取得 LIFF ID（數字-英數），填回 `site-config.json` 的 `booking.liffId`。
4. 官方帳號圖文選單加一個「線上訂位」按鈕，連結填 `https://liff.line.me/<LIFF ID>`。

## 四、訂位後端 Apps Script（約 15 分鐘）

1. 店家 Google 帳號建一個試算表，命名「<店名>訂位」。
2. 試算表選單「擴充功能 → Apps Script」，刪掉預設內容，
   貼上 `backend/Code.gs` 全文。
3. 改程式最上方常數：`CHANNEL_ACCESS_TOKEN`、`ADMIN_USER_ID`、`ADMIN_EMAIL`、
   `WEB_APP_URL`、`TOKEN_SECRET`（自訂隨機字串，設定後不要改）、`SHEET_ID`、
   `SHOP_NAME`、`SHOP_PHONE_DISPLAY`。試算表訂位分頁欄位：A 編號、B 時間戳記、
   C 姓名、D 電話、E Email、F 日期、G 時間、H 人數、I 備註、J 狀態。
4. 右上「部署 → 新增部署作業」：類型選「網頁應用程式」，
   執行身分選「我」，存取權選「任何人」。第一次會要求授權，照畫面允許。
5. 複製部署網址（script.google.com/macros/s/.../exec），
   填回 `site-config.json` 的 `booking.apiUrl`，重新產生網站。
6. 裝觸發器：「觸發器」頁新增時間驅動、每日約 18:00、執行
   `sendTomorrowReminders`（前一天提醒信）；用 Google 表單進單再加
   表單提交觸發器 `onFormSubmit`。
7. 測試：網站訂位頁送一筆測試訂位，確認試算表出現新列、
   LINE 收到通知、信箱收到通知信。測完刪掉測試列。

之後改後端程式：改完要「部署 → 管理部署作業 → 編輯 → 新版本」，
網址不變；只按儲存不會生效，這是最常見的坑。

## 五、日常操作

- 看訂位：開試算表「訂位」分頁，或等 LINE 通知。
- 確認/取消：改「訂位狀態」欄（待確認/已確認/已取消），v1 不自動回覆客人，
  店家電話或 LINE 回覆客人。
- 暫停訂位/公休/額滿：改網站 `booking-config.json`，
  `paused` 全面暫停、`closedDates` 公休日、`fullDates` 整日額滿、
  `fullSlots` 指定日期額滿時段。改完推上 GitHub 約一分鐘生效。

## 免費額度與限制

- Apps Script：每日寄信與 UrlFetch 額度遠高於一般餐廳訂位量。
- LINE Messaging API：免費方案每月推播訊息有上限（依方案），
  只推管理員通知用量極低；若要推播給客人做提醒，要算訊息量。
- 後端有同時段人數上限（slotCap 預設 20，設定分頁可改，表單與官網合計），
  超過自動回 SLOT_FULL；整日額滿/公休另外用 booking-config 關閉。
- 客人完成信含簽名取消連結，前一天 18:00 自動提醒信，取消即時通知店家。
