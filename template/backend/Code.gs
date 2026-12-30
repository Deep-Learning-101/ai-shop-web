/**
 * ============================================================
 * 店家訂位整合系統（模版版）
 * 部署清單：
 *
 * 1. 常數填入：CHANNEL_ACCESS_TOKEN、ADMIN_USER_ID、WEB_APP_URL、
 *    ADMIN_EMAIL、SHEET_ID 填店家自己的值；TOKEN_SECRET 自訂一組
 *    隨機字串，設定後不要再改 (改了舊信裡的取消連結會失效)；
 *    店家通知信箱以「設定」分頁的 adminEmail 為準 (逗號可填多個，
 *    改了存檔即生效)，沒填才用常數 ADMIN_EMAIL。
 * 2. 觸發器：onFormSubmit (表單提交時) 綁 Google 表單；
 *    新增時間驅動、每日約 18:00、執行 sendTomorrowReminders。
 * 3. Web App：部署為網頁應用程式，執行身分「我」、存取權「任何人」，
 *    部署網址填回 WEB_APP_URL 與網站 site-config.json 的 booking.apiUrl。
 *    之後改程式用「管理部署項目」更新既有部署，不要新增部署，
 *    網址維持不變，舊確認信裡的連結才能繼續使用。
 * 4. LINE 客人訊息本版不自動回覆，客人傳訊息由店家在 LINE 後台人工回。
 * 5. 試算表分頁：設定、系統紀錄由程式需要時自動建立；
 *    設定分頁不存在或缺鍵時，程式用內建預設值，不會出錯。
 *    訂位分頁欄位：A 訂位編號、B 時間戳記、C 姓名、D 電話、E Email、
 *    F 日期、G 時間、H 人數、I 備註、J 訂位狀態。
 * ============================================================
 */

// ===== 全域設定 (部署時填入，作法見上方清單) =====
var CHANNEL_ACCESS_TOKEN = '***';
var ADMIN_USER_ID = '***';
var ADMIN_EMAIL = '***@gmail.com';
var WEB_APP_URL = 'https://script.google.com/macros/s/***/exec';
var TOKEN_SECRET = '***';

var SHEET_ID = '***';
var SHEET_NAME = '表單回應 1';
var SHOP_NAME = '範例餐酒館';
var SHOP_PHONE_DISPLAY = '02-1234-5678';
var TZ = 'Asia/Taipei';
var BOOKABLE_DAYS = 30; // 只能訂今天起 30 天內

// 狀態詞：新進單一律用新詞，舊詞只在相容舊確認連結時出現
var STATUS_NEW = '新訂位';
var STATUS_DONE = '已完成';
var STATUS_NOSHOW = 'No-Show';
var STATUS_CANCELLED = '已取消';
var STATUS_LEGACY_CONFIRMED = '客戶已確認';

// 設定分頁缺漏時的預設值
var DEFAULT_SETTINGS = {
  lineNotifyBoss: true,
  emailNotifyBoss: true,
  adminEmail: '',
  slotCap: 20,
  slots: ['18:30', '19:00', '19:30', '20:00', '20:30', '21:00',
          '21:30', '22:00', '22:30', '23:00', '23:30']
};

// ===== 設定讀取 =====
function getSettings_() {
  var s = {
    lineNotifyBoss: DEFAULT_SETTINGS.lineNotifyBoss,
    emailNotifyBoss: DEFAULT_SETTINGS.emailNotifyBoss,
    adminEmail: DEFAULT_SETTINGS.adminEmail,
    slots: DEFAULT_SETTINGS.slots.slice()
  };
  s.slotCap = DEFAULT_SETTINGS.slotCap;
  try {
    var ss = SpreadsheetApp.openById(SHEET_ID);
    var sheet = ss.getSheetByName('設定');
    if (!sheet) return s;
    var values = sheet.getDataRange().getValues();
    for (var i = 0; i < values.length; i++) {
      var key = String(values[i][0] || '').trim();
      var val = values[i][1];
      if (key === 'lineNotifyBoss') s.lineNotifyBoss = parseBool_(val, s.lineNotifyBoss);
      else if (key === 'emailNotifyBoss') s.emailNotifyBoss = parseBool_(val, s.emailNotifyBoss);
      else if (key === 'adminEmail') {
        var em = String(val || '').trim();
        if (em && em.indexOf('@') >= 0) s.adminEmail = em;
      }
      else if (key === 'slotCap') {
        var cap = parseInt(val, 10);
        if (!isNaN(cap) && cap > 0) s.slotCap = cap;
      } else if (key === 'slots') {
        var list = String(val || '').split(/[,、，\s]+/).map(function (t) {
          return normalizeTime_(t);
        }).filter(function (t) { return !!t; });
        if (list.length) s.slots = list;
      }
    }
  } catch (err) {
    console.log('getSettings_ 讀取失敗，改用預設值：' + err);
  }
  return s;
}

function parseBool_(val, fallback) {
  if (typeof val === 'boolean') return val;
  var t = String(val).trim().toUpperCase();
  if (['TRUE', 'YES', 'Y', '1', 'ON', '是', '開'].indexOf(t) >= 0) return true;
  if (['FALSE', 'NO', 'N', '0', 'OFF', '否', '關'].indexOf(t) >= 0) return false;
  return fallback;
}

// 人數欄在表單來源是「2位」這類文字，Number() 會變 NaN，一律用這支解析
function parsePax_(v) {
  if (typeof v === 'number') return isNaN(v) ? 0 : Math.floor(v);
  var m = String(v === null || v === undefined ? '' : v).match(/\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

// ===== 試算表存取 =====
function getBookSheet_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  return ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
}

function getOrCreateSheet_(name, headers) {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length) sheet.appendRow(headers);
  }
  return sheet;
}

// ===== 日期與時間工具 =====
function todayKey_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function dateKey_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  }
  var m = String(v).trim().replace(/\//g, '-').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  var key = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  return isRealDateKey_(key) ? key : null;
}

function isRealDateKey_(key) {
  var p = key.split('-');
  var y = +p[0], mo = +p[1], d = +p[2];
  var dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function addDaysKey_(key, days) {
  var p = key.split('-');
  var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
  return dt.getUTCFullYear() + '-' +
    ('0' + (dt.getUTCMonth() + 1)).slice(-2) + '-' +
    ('0' + dt.getUTCDate()).slice(-2);
}

function dateDisplay_(key) {
  if (!key) return '';
  var p = key.split('-');
  var wd = ['日', '一', '二', '三', '四', '五', '六'][
    new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()];
  return (+p[0]) + ' 年 ' + (+p[1]) + ' 月 ' + (+p[2]) + ' 日 (週' + wd + ')';
}

function normalizeTime_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    return Utilities.formatDate(v, TZ, 'HH:mm');
  }
  var m = String(v).trim().match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return ('0' + (+m[1])).slice(-2) + ':' + m[2];
}

// ===== 訂位編號與簽名 =====
function generateBookingId_(sheet) {
  var used = {};
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (ids[i][0]) used[String(ids[i][0]).trim()] = true;
    }
  }
  for (var tries = 0; tries < 100; tries++) {
    var id = 'R-' + Math.floor(10000 + Math.random() * 90000);
    if (!used[id]) return id;
  }
  throw new Error('generateBookingId_：無法產生不重複的訂位編號');
}

function findRowById_(sheet, bookingId) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === bookingId) return i + 2;
  }
  return -1;
}

function signToken_(bookingId) {
  var raw = Utilities.computeHmacSha256Signature(bookingId, TOKEN_SECRET);
  return Utilities.base64EncodeWebSafe(raw).replace(/=+$/, '');
}
function isValidToken_(bookingId, token) {
  if (!bookingId || !token) return false;
  return String(token).replace(/=+$/, '') === signToken_(bookingId);
}

function cancelUrl_(bookingId) {
  return WEB_APP_URL + '?action=cancel&id=' + encodeURIComponent(bookingId) +
    '&token=' + encodeURIComponent(signToken_(bookingId));
}

function legacyConfirmUrl_(bookingId) {
  return WEB_APP_URL + '?action=confirm&id=' + encodeURIComponent(bookingId);
}

// ===== LINE 推播 =====
function pushLineMessage(msg, targetUserId) {
  if (!targetUserId) return;
  try {
    var resp = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + CHANNEL_ACCESS_TOKEN },
      payload: JSON.stringify({
        to: targetUserId,
        messages: [{ type: 'text', text: msg }]
      }),
      muteHttpExceptions: true
    });
    // 留下回應碼，權杖失效 (401) 這類失敗才在執行紀錄看得到，不再默默失敗
    console.log('LINE 推播回應碼：' + resp.getResponseCode());
  } catch (err) {
    console.log('pushLineMessage 失敗：' + err);
  }
}

function notifyBossLine_(settings, text) {
  if (settings.lineNotifyBoss) pushLineMessage(text, ADMIN_USER_ID);
}

function notifyBossEmail_(settings, subject, text) {
  var to = (settings.adminEmail && settings.adminEmail.indexOf('@') >= 0)
    ? settings.adminEmail : ADMIN_EMAIL;
  if (!settings.emailNotifyBoss || !to ||
      to.indexOf('@') < 0 || to.indexOf('部署時') === 0) return;
  try {
    MailApp.sendEmail(to, subject, text);
  } catch (err) {
    console.log('notifyBossEmail_ 失敗：' + err);
  }
}

function bossBookingText_(title, b) {
  var lines = [
    title,
    '編號：' + b.id,
    '姓名：' + b.name,
    '電話：' + b.phone,
    '日期：' + dateDisplay_(b.dateKey) + ' ' + b.time,
    '人數：' + b.pax + ' 位'
  ];
  if (b.source) lines.push('來源：' + (b.source === 'web' ? '官網' : 'Google 表單'));
  if (b.remarks) lines.push('備註：' + b.remarks);
  return lines.join('\n');
}

// ===== 客人信件 =====
function bookingSummaryText_(b) {
  return [
    '訂位編號：' + b.id,
    '日期：' + dateDisplay_(b.dateKey),
    '時間：' + b.time,
    '人數：' + b.pax + ' 位',
    '姓名：' + b.name
  ].join('\n');
}

function sendCompletionEmail_(b) {
  if (!b.email) return;
  var cancel = cancelUrl_(b.id);
  var subject = '[' + SHOP_NAME + '] 訂位完成通知 (' + b.id + ')';
  var text = b.name + ' 您好，感謝您的訂位，訂位已成立。\n\n' +
    bookingSummaryText_(b) + '\n\n' +
    '如需取消訂位，請點此連結 (不用登入)：\n' + cancel + '\n\n' +
    '期待您的光臨。\n' + SHOP_NAME + ' (' + SHOP_PHONE_DISPLAY + ')';
  var html = '<div style="font-family:sans-serif;line-height:1.7;color:#222">' +
    '<p>' + b.name + ' 您好，感謝您的訂位，訂位已成立。</p>' +
    '<p>' + bookingSummaryText_(b).replace(/\n/g, '<br>') + '</p>' +
    '<p><a href="' + cancel + '" style="display:inline-block;padding:10px 18px;' +
    'border:1px solid #999;border-radius:6px;color:#333;text-decoration:none">取消訂位</a></p>' +
    '<p>期待您的光臨。<br>' + SHOP_NAME + ' (' + SHOP_PHONE_DISPLAY + ')</p></div>';
  try {
    MailApp.sendEmail({ to: b.email, subject: subject, body: text, htmlBody: html, name: SHOP_NAME });
  } catch (err) {
    console.log('sendCompletionEmail_ 失敗：' + err);
  }
}

function sendReminderEmail_(b) {
  if (!b.email) return;
  var cancel = cancelUrl_(b.id);
  var subject = '[' + SHOP_NAME + '] 明日訂位提醒 (' + b.id + ')';
  var text = b.name + ' 您好，提醒您明天有一筆訂位：\n\n' +
    bookingSummaryText_(b) + '\n\n' +
    '期待您的光臨。若行程有變，請點此連結取消訂位 (不用登入)：\n' + cancel + '\n\n' +
    SHOP_NAME + ' (' + SHOP_PHONE_DISPLAY + ')';
  var html = '<div style="font-family:sans-serif;line-height:1.7;color:#222">' +
    '<p>' + b.name + ' 您好，提醒您明天有一筆訂位：</p>' +
    '<p>' + bookingSummaryText_(b).replace(/\n/g, '<br>') + '</p>' +
    '<p>期待您的光臨。若行程有變：<br>' +
    '<a href="' + cancel + '" style="display:inline-block;padding:10px 18px;' +
    'border:1px solid #999;border-radius:6px;color:#333;text-decoration:none">取消訂位</a></p>' +
    '<p>' + SHOP_NAME + ' (' + SHOP_PHONE_DISPLAY + ')</p></div>';
  try {
    MailApp.sendEmail({ to: b.email, subject: subject, body: text, htmlBody: html, name: SHOP_NAME });
  } catch (err) {
    console.log('sendReminderEmail_ 失敗：' + err);
  }
}

// ===== 管道一：Google 表單進單 =====
function onFormSubmit(e) {
  var sheet = getBookSheet_();
  var row = (e && e.range) ? e.range.getRow() : sheet.getLastRow();
  var settings = getSettings_();
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { console.log('onFormSubmit 拿鎖失敗：' + err); }

  var bookingId;
  try {
    bookingId = generateBookingId_(sheet);
    sheet.getRange(row, 1).setValue(bookingId);   // A 訂位編號
    sheet.getRange(row, 10).setValue(STATUS_NEW); // J 訂位狀態
  } finally {
    lock.releaseLock();
  }

  var v = sheet.getRange(row, 1, 1, 10).getValues()[0];
  var b = {
    id: bookingId,
    name: String(v[2] || '').trim(),
    phone: String(v[3] || '').trim(),
    email: String(v[4] || '').trim(),
    dateKey: dateKey_(v[5]),
    time: normalizeTime_(v[6]) || String(v[6] || ''),
    pax: parsePax_(v[7]),
    remarks: String(v[8] || '').trim(),
    source: 'form'
  };

  sendCompletionEmail_(b);
  notifyBossLine_(settings, bossBookingText_('新訂位通知', b));
  notifyBossEmail_(settings,
    '[' + SHOP_NAME + '] 新訂位通知 (' + b.id + ')',
    bossBookingText_('新訂位通知', b));
}

// ===== doPost：官網訂位 JSON 與 LINE Webhook 共用入口 =====
function doPost(e) {
  var raw = (e && e.postData && e.postData.contents) || '';
  var json = null;
  try { json = JSON.parse(raw); } catch (err) { json = null; }

  if (json && Object.prototype.toString.call(json.events) === '[object Array]') {
    // LINE Webhook：不處理客人訊息，只回 200 避免 LINE 重試
    return ContentService.createTextOutput('OK');
  }
  if (json && json.source === 'web') {
    return jsonOut_(handleWebBooking_(json));
  }
  return ContentService.createTextOutput('OK');
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ===== 管道二：官網訂位 =====
function handleWebBooking_(p) {
  var settings = getSettings_();
  var name = String(p.name || '').trim();
  var phone = String(p.phone || '').trim();
  var email = String(p.email || '').trim();
  var remarks = String(p.remarks || '').trim();

  if (!name || !phone || !email) {
    return { ok: false, code: 'MISSING_FIELDS', message: '姓名、電話、Email 都是必填，請完整填寫。' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, code: 'INVALID_EMAIL', message: 'Email 格式不正確，請再確認。' };
  }
  if (!/^\+?[0-9\- ]{8,16}$/.test(phone)) {
    return { ok: false, code: 'INVALID_PHONE', message: '電話格式不正確，請再確認。' };
  }

  var dateKey = dateKey_(p.date);
  if (!dateKey) {
    return { ok: false, code: 'INVALID_DATE', message: '訂位日期不正確，請重新選擇。' };
  }
  var today = todayKey_();
  if (dateKey < today || dateKey > addDaysKey_(today, BOOKABLE_DAYS)) {
        return { ok: false, code: 'DATE_OUT_OF_RANGE', message: '只能訂今天起 ' + BOOKABLE_DAYS + ' 天內的日期。' };
  }

  var time = normalizeTime_(p.time);
  if (!time || settings.slots.indexOf(time) < 0) {
    return { ok: false, code: 'INVALID_TIME', message: '訂位時間不正確，請重新選擇。' };
  }

  var pax = parseInt(p.pax, 10);
  if (isNaN(pax) || pax < 1) {
    return { ok: false, code: 'INVALID_PAX', message: '用餐人數不正確，請重新選擇。' };
  }
  if (pax >= 5) {
    return { ok: false, code: 'PAX_TOO_MANY', message: '5 位 (含) 以上請來電 ' + SHOP_PHONE_DISPLAY + ' 訂位，謝謝。' };
  }

  var sheet = getBookSheet_();
  var lock = LockService.getScriptLock();
  var bookingId;
  try {
    lock.waitLock(20000);
    // 同時段人數上限：同表同日同時段、排除已取消，表單與官網合計
    var used = 0;
    var lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      var rows = sheet.getRange(2, 1, lastRow - 1, 10).getValues();
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i][9]).trim() === STATUS_CANCELLED) continue;
        if (dateKey_(rows[i][5]) === dateKey &&
            normalizeTime_(rows[i][6]) === time) {
          used += parsePax_(rows[i][7]);
        }
      }
    }
    if (used + pax > settings.slotCap) {
      return { ok: false, code: 'SLOT_FULL', message: '這個時段已經訂滿了，請改選其他時段，或來電 ' + SHOP_PHONE_DISPLAY + ' 協助。' };
    }
    bookingId = generateBookingId_(sheet);
    // 電話欄先設為文字格式，避免 09 開頭被試算表當數字吃掉前導 0
    var newRow = sheet.getLastRow() + 1;
    sheet.getRange(newRow, 4).setNumberFormat('@');
    sheet.getRange(newRow, 1, 1, 10).setValues([[bookingId, new Date(), name, phone, email,
                     dateKey, time, pax, remarks, STATUS_NEW]]);
  } catch (err) {
    console.log('handleWebBooking_ 寫入失敗：' + err);
    return { ok: false, code: 'SERVER_ERROR', message: '系統忙碌中，請稍後再試，或來電 ' + SHOP_PHONE_DISPLAY + ' 訂位。' };
  } finally {
    lock.releaseLock();
  }

  var b = { id: bookingId, name: name, phone: phone, email: email,
            dateKey: dateKey, time: time, pax: pax, remarks: remarks, source: 'web' };
  sendCompletionEmail_(b);
  notifyBossLine_(settings, bossBookingText_('新訂位通知', b));
  notifyBossEmail_(settings,
    '[' + SHOP_NAME + '] 新訂位通知 (' + b.id + ')',
    bossBookingText_('新訂位通知', b));
  return { ok: true, bookingId: bookingId, message: '訂位完成，編號 ' + bookingId + '。' };
}


// ===== doGet：取消連結 (新，驗簽名) 與確認連結 (舊信相容，不驗簽名) =====
function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = String(p.action || '');
  var bookingId = String(p.id || '').trim();
  if (!bookingId) return htmlPage_('連結不完整', '這個連結缺少訂位編號，請來電 ' + SHOP_PHONE_DISPLAY + ' 協助。');
  if (action === 'cancel') return handleCancel_(bookingId, String(p.token || ''));
  if (action === 'confirm') return handleLegacyConfirm_(bookingId);
  return htmlPage_('無法處理', '這個連結不正確，請來電 ' + SHOP_PHONE_DISPLAY + ' 協助。');
}

function readBookingRow_(sheet, row) {
  var v = sheet.getRange(row, 1, 1, 10).getValues()[0];
  return { id: String(v[0]).trim(), name: String(v[2] || ''), phone: String(v[3] || ''),
           email: String(v[4] || ''), dateKey: dateKey_(v[5]) || '',
           time: normalizeTime_(v[6]) || String(v[6] || ''),
           pax: parsePax_(v[7]), remarks: String(v[8] || ''),
           status: String(v[9] || '').trim() };
}

function handleCancel_(bookingId, token) {
  if (!isValidToken_(bookingId, token)) {
    return htmlPage_('連結驗證失敗', '這個取消連結不正確或已失效，請來電 ' + SHOP_PHONE_DISPLAY + ' 協助取消。');
  }
  var sheet = getBookSheet_();
  var row = findRowById_(sheet, bookingId);
  if (row < 0) return htmlPage_('找不到訂位', '找不到這筆訂位，請來電 ' + SHOP_PHONE_DISPLAY + ' 協助。');
  var b = readBookingRow_(sheet, row);
  if (b.status === STATUS_CANCELLED) {
    return htmlPage_('已取消', '訂位編號 ' + bookingId + ' 已取消，無需重複操作。');
  }
  sheet.getRange(row, 10).setValue(STATUS_CANCELLED);
  var settings = getSettings_();
  var text = bossBookingText_('客人已取消訂位', b);
  notifyBossLine_(settings, text);
  notifyBossEmail_(settings, '[' + SHOP_NAME + '] 訂位取消通知 (' + bookingId + ')', text);
  return htmlPage_('取消完成', '已取消您的訂位 (編號 ' + bookingId + ')。<br>期待下次光臨。');
}

function handleLegacyConfirm_(bookingId) {
  var sheet = getBookSheet_();
  var row = findRowById_(sheet, bookingId);
  if (row < 0) return htmlPage_('找不到訂位', '找不到這筆訂位，請來電 ' + SHOP_PHONE_DISPLAY + ' 協助。');
  var b = readBookingRow_(sheet, row);
  if (b.status === STATUS_LEGACY_CONFIRMED) {
    return htmlPage_('已確認', '訂位已確認，無需重複操作。期待您的光臨。');
  }
  sheet.getRange(row, 10).setValue(STATUS_LEGACY_CONFIRMED);
  sheet.getRange(row, 1, 1, 10).setBackground('#d9ead3');
  var settings = getSettings_();
  notifyBossLine_(settings, bossBookingText_('訂位成立 (客人已按確認)', b));
  return htmlPage_('確認成功', '感謝您的確認，訂位成立。<br>期待您的光臨。');
}

function htmlPage_(title, bodyHtml) {
  var html = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + title + '｜' + SHOP_NAME + '</title></head>' +
    '<body style="font-family:sans-serif;background:#111;color:#eee;text-align:center;padding:48px 20px">' +
    '<h2 style="color:#D4AF37">' + title + '</h2><p style="line-height:1.8">' + bodyHtml + '</p>' +
    '<p style="color:#999">' + SHOP_NAME + ' (' + SHOP_PHONE_DISPLAY + ')</p></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle(title + '｜' + SHOP_NAME);
}

// ===== 前一天自動提醒 (每日觸發器約 18:00 執行) =====
function sendTomorrowReminders() {
  var settings = getSettings_();
  var sheet = getBookSheet_();
  var tomorrow = addDaysKey_(todayKey_(), 1);
  var today = todayKey_();
  var logSheet = getOrCreateSheet_('系統紀錄', ['訂位編號', '提醒日期']);

  // 已寄過的 (編號|今天) 不重複寄
  var sent = {};
  if (logSheet.getLastRow() >= 2) {
    var logs = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, 2).getValues();
    for (var i = 0; i < logs.length; i++) {
      sent[String(logs[i][0]).trim() + '|' + (dateKey_(logs[i][1]) || String(logs[i][1]).trim())] = true;
    }
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var rows = sheet.getRange(2, 1, lastRow - 1, 10).getValues();
  for (var j = 0; j < rows.length; j++) {
    var v = rows[j];
    if (String(v[9]).trim() !== STATUS_NEW) continue;
    if (dateKey_(v[5]) !== tomorrow) continue;
    var bookingId = String(v[0]).trim();
    if (!bookingId || sent[bookingId + '|' + today]) continue;

    var b = { id: bookingId, name: String(v[2] || ''), phone: String(v[3] || ''),
              email: String(v[4] || ''), dateKey: tomorrow,
              time: normalizeTime_(v[6]) || String(v[6] || ''),
              pax: parsePax_(v[7]), remarks: String(v[8] || ''), source: 'form' };

    sendReminderEmail_(b);
    logSheet.appendRow([bookingId, today]);
    sent[bookingId + '|' + today] = true;
  }
}
