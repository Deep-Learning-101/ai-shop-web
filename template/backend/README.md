# 訂位後端範本

`Code.gs` 是實際營運驗證過的訂位後端範本，機密值皆為範例，部署時換成自己的。功能：

- 雙管道進單：官網訂位 JSON（source=web）＋ Google 表單（onFormSubmit 觸發器）
- 同時段人數上限（slotCap，預設 20，設定分頁可改，表單與官網合計、排除已取消）
- 訂位編號 R-xxxxx、客人完成信含簽名取消連結（HMAC，免登入）
- 前一天 18:00 自動提醒信（sendTomorrowReminders，每日觸發器，系統紀錄防重複）
- 店家通知：LINE 推播管理員＋通知信，設定分頁可開關、改信箱、改時段清單
- 驗證：必填、Email/電話格式、30 天內日期、時段白名單、5 人以上請來電
- 舊確認連結相容（action=confirm）

部署步驟見 `../LINE與後端設定說明.md`。常數區填：
CHANNEL_ACCESS_TOKEN、ADMIN_USER_ID、ADMIN_EMAIL、WEB_APP_URL、
TOKEN_SECRET（自訂隨機字串，設定後不要改）、SHEET_ID、SHOP_NAME、SHOP_PHONE_DISPLAY。
