/**
 * Cheers mate DM（個人ページ）の受け口　2026-11-17
 *
 * 画面：https://auscheersmate11-afk.github.io/tabicari-dashboard/cm/#k=<合言葉>（旅キャリGo と同じ作り・同じ色）
 *
 * 今の「抹茶の配布」の仕組みはそのまま使う。このスクリプトは、本人の専用スプシ（◯◯さん専用_抹茶スプレッドシート一覧）の
 * 「見込み顧客リスト」を読んで画面に出し、ボタンが押されたら同じシートの「ステータス」を書きかえるだけ。
 *   ・送信済み      → ステータス＝送信完了・送った方法（画面で選んだもの）
 *   ・あえて送らない → ステータス＝あえて送らない・送らない理由（その他のときはメモにも一言）
 * Customer List への記入・翌朝の回収・ほかの人への回し直しは、これまでどおり毎時の配布の仕組みがやる（ここでは触らない）。
 *
 * 置き場所：新しい Apps Script プロジェクト（script.google.com → 新しいプロジェクト「Cheers mate DM」）にこのファイルだけ貼る。
 * 使う表：
 *   (元データ)抹茶アプローチ先リスト・成約分析（MASTER_ID）… 「配布先」A受講生・D抹茶スプレッドシート一覧URL、「配布台帳」（自分の数字）
 *   Customer List（LIST_ID）「全体共有リスト」… さがす（重複チェック）と返信の数（読むだけ）
 *
 * 画面から POST（本文は JSON・Content-Type text/plain）
 *   {action:"me",    key}                       … 名前・未送信のカード・自分の数字
 *   {action:"sent",  key, id, method}           … id＝配布ID
 *   {action:"skip",  key, id, reason, note}
 *   {action:"check", key, q}                    … Instagram のユーザー名 or URL で Customer List を見る（読むだけ）
 *   {action:"batch", key, ops:[{a:'sent'|'skip', id, method, tno, reason, note}]} … 端末にたまった操作をまとめて1回で（2026-12-10）
 *
 * 2026-12-10 菊地さん指示「旅キャリGoと同じく、送ったらすぐスプシに転記・自分のページにもすぐ反映」：
 *   送信済みを書いたら、返事に「記入のお願い券」（qs：名前・時刻・CMQ_SECRET で作った署名）を付ける。ページがそれを (元データ)スプシの Apps Script
 *   （mg_api.gs の doPost → cm_quick.gs）に送ると、その場で Customer List・配布台帳・リスト・送信ログに記入する
 *   （スクリプトプロパティ CMQ_URL＝そのウェブアプリのURL、CMQ_SECRET＝cmqSetup で作った合言葉。ここから UrlFetch で呼ばないのは、新しい権限の承認が要らないようにするため）。
 *   記入できなかったときは今までどおり毎時の記入で入る。
 *   自分の数字（今日・今月・累計）は、台帳の数＋「専用スプシで送信完了なのに、まだ台帳の数に入っていない行」で数える（記入待ち・数字の作り直し待ちでも減らない）。
 *
 * 本人確認は合言葉：スクリプトプロパティ CM_KEYS = {"合言葉": "受講生の名前"}（cmIssueKeys で作る。名前ごとの個人ページURLは cmIssueKeys のログと「個人ページURL」タブに出る）
 */

var CM = {
  MASTER_ID: '1ZbuIyv3--0ofzEbZW6XmGbyxDSlfK8r_uVKe326yviA',
  LIST_ID: '1qSUsQ1wg3eqveWJH85v6I0xTk49-Qa6fZi6uvfSpmps',
  LIST_TAB: '全体共有リスト',
  DEST_TAB: '配布先',
  LEDGER_TAB: '配布台帳',
  MY_TAB: '見込み顧客リスト',
  URL_TAB: '個人ページURL',
  TPL_TAB: '送る文章',            // A番号・D件名（メールの件名が文章に無いときに使う）・E本文
  IG_TPL: 'T10',                  // インスタで送るときの文章（2026-11-18 菊地さん指定。{SHOP}＝店名・{NAME}＝配布先の英語の名前）      // cmIssueKeys が (元データ) に作る：名前・個人ページURL
  GOAL: 500,                      // 月の目標（画面の「今月」）
  APP_BASE: 'https://auscheersmate11-afk.github.io/tabicari-dashboard/cm/#k=',
  TZ: 'Asia/Tokyo',
  CACHE_MIN: 25                   // 数字（台帳・Customer List）を覚えておく分数（cmWarm が10分ごとに作り直す）
};

function doGet() { return cmOut_({ ok: false, error: 'post' }); }

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return cmOut_({ ok: false, error: 'json' }); }
  var name = cmWho_(req.key);
  if (!name) { Utilities.sleep(800); return cmOut_({ ok: false, error: 'key' }); }   // 合言葉の総当たりを遅くする
  try {
    if (req.action === 'check') return cmOut_(cmCheck_(name, req));
    if (req.action === 'pref') return cmOut_(cmPrefSet_(name, req));
    var P = cmPerson_(name);
    if (!P) return cmOut_({ ok: false, error: 'who' });
    if (req.action === 'me') { var me = cmMe_(P); if (me && me.ok) me.pref = cmPrefGet_(name); return cmOut_(me); }
    if (req.action === 'sent') return cmOut_(cmSet_(P, req, 'sent'));
    if (req.action === 'skip') return cmOut_(cmSet_(P, req, 'skip'));
    if (req.action === 'batch') return cmOut_(cmBatch_(P, req.ops));
    return cmOut_({ ok: false, error: 'action' });
  } catch (err) {
    console.error(err);
    return cmOut_({ ok: false, error: 'server' });
  }
}

// 送るアドレス・メール署名：端末をまたいで同じにするため、本人ごとにスクリプトプロパティ PREF_<名前> に保存（2026-11-21）
function cmPrefKey_(name) { return 'PREF_' + cmNorm_(name); }
function cmPrefGet_(name) {
  var raw = PropertiesService.getScriptProperties().getProperty(cmPrefKey_(name));
  if (!raw) return { set: false, from: '', sig: '' };
  try { var o = JSON.parse(raw); return { set: true, from: String(o.from || ''), sig: String(o.sig || '') }; } catch (e) { return { set: false, from: '', sig: '' }; }
}
function cmPrefSet_(name, req) {
  var from = String(req.from || '').trim().slice(0, 120);
  if (from && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) return { ok: false, error: 'from' };
  var sig = String(req.sig || '').slice(0, 1500);
  PropertiesService.getScriptProperties().setProperty(cmPrefKey_(name), JSON.stringify({ from: from, sig: sig }));
  return { ok: true };
}
function cmOut_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function cmKeys_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CM_KEYS') || '{}'); } catch (e) { return {}; } }
function cmWho_(key) { key = String(key || ''); if (key.length < 16) return ''; return cmKeys_()[key] || ''; }
function cmNorm_(s) { return String(s || '').replace(/[\s　]/g, '').replace(/髙/g, '高'); }
function cmToday_() { return Utilities.formatDate(new Date(), CM.TZ, 'yyyy/MM/dd'); }
function cmDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CM.TZ, 'yyyy/MM/dd');
  var m = String(v || '').match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  return m ? m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2) : '';
}
function cmAddDays_(ymd, n) { var p = ymd.split('/'); return Utilities.formatDate(new Date(+p[0], +p[1] - 1, +p[2] + n, 12), CM.TZ, 'yyyy/MM/dd'); }
function cmDiff_(a, b) { var f = function (s) { var p = s.split('/'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }; return Math.round((f(a) - f(b)) / 864e5); }
function cmSheetId_(url) { var m = String(url || '').match(/\/d\/([A-Za-z0-9_-]{20,})/); return m ? m[1] : ''; }

// Instagram のユーザー名（URL・@付き・?igsh= 付きでも）
function cmUser_(q) {
  var s = String(q || '').trim(), m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i);
  if (m) s = m[1]; else if (/^@/.test(s) || /^[A-Za-z0-9._]+$/.test(s)) s = s.replace(/^@/, ''); else return '';
  s = s.toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(s) || /^(p|reel|reels|explore|stories|accounts)$/.test(s)) return '';
  return s;
}

// 配布先の行（名前 → 専用スプシ）
function cmPerson_(name) {
  var v = SpreadsheetApp.openById(CM.MASTER_ID).getSheetByName(CM.DEST_TAB).getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    if (cmNorm_(v[i][0]) !== cmNorm_(name)) continue;
    var id = cmSheetId_(v[i][3]);
    if (!id) return null;
    return { name: String(v[i][0]).trim(), perDay: Number(v[i][2]) || 0, sheetId: id, en: String(v[i][8] || '') };
  }
  return null;
}

// 見込み顧客リスト（2行目が見出し・3行目から）。見出しの名前で列を探す
function cmMy_(P) {
  var sh = SpreadsheetApp.openById(P.sheetId).getSheetByName(CM.MY_TAB);
  var last = sh.getLastRow(), lastC = sh.getLastColumn();
  var head = sh.getRange(2, 1, 1, lastC).getValues()[0].map(String);
  var col = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; };
  var C = { date: col(/^配布日/), due: col(/^送信期限/), st: col(/^ステータス/), how: col(/^送った方法/), shop: col(/^会社名/), country: col(/^国$/), kind: col(/^種類/),
            url: col(/^URL/), ig: col(/^Instagram/), mail: col(/^メール/), text: col(/^1通目の文章/), tno: col(/^文章の番号/), cl: col(/^Customer List/), memo: col(/^メモ/),
            id: col(/^配布ID/), list: col(/^リスト$/), mid: col(/^管理ID/), phone: col(/^電話/), why: col(/^送らない理由/) };
  var v = last >= 3 ? sh.getRange(3, 1, last - 2, lastC).getValues() : [];
  var reasons = [];
  try { var dv = C.why >= 0 ? sh.getRange(3, C.why + 1).getDataValidation() : null; if (dv) reasons = dv.getCriteriaValues()[0].map(String); } catch (e) {}
  return { sh: sh, C: C, v: v, reasons: reasons };
}

// 「送る文章」タブ：番号→件名・本文。6時間覚えておく
function cmTpls_() {
  var c = CacheService.getScriptCache(), k = 'cm_tpl2', v = c.get(k);
  if (v) return JSON.parse(v);
  var o = { subj: {}, body: {} };
  try {
    var sh = SpreadsheetApp.openById(CM.MASTER_ID).getSheetByName(CM.TPL_TAB);
    sh.getRange(1, 1, sh.getLastRow(), 5).getValues().forEach(function (r) {
      var n = String(r[0]).trim(); if (!/^T\d+/.test(n)) return;
      if (r[3]) o.subj[n] = String(r[3]);
      if (n === CM.IG_TPL && r[4]) o.body[n] = String(r[4]);
    });
    c.put(k, JSON.stringify(o), 21600);
  } catch (e) {}
  return o;
}

// 新規リスト／再アプローチリストのどちらから配られたか（「リスト」列、無ければ管理IDの頭 N=新規・I/R=再アプローチ）
function cmList_(r, C) {
  var v = C.list >= 0 ? String(r[C.list] || '').trim() : '';
  if (/新規/.test(v)) return '新規'; if (/再/.test(v)) return '再アプローチ';
  var m = C.mid >= 0 ? String(r[C.mid] || '').trim().charAt(0).toUpperCase() : '';
  return m === 'N' ? '新規' : (m === 'I' || m === 'R') ? '再アプローチ' : '';
}
function cmMe_(P) {
  var M = cmMy_(P), C = M.C, today = cmToday_();
  var cards = [], T = cmTpls_(), subj = T.subj;
  M.v.forEach(function (r) {
    if (String(r[C.st]).trim() !== '未送信' || !r[C.id]) return;
    var due = cmDate_(r[C.due]);
    var ig = cmUser_(r[C.ig]) || cmUser_(r[C.url]);
    cards.push({ id: String(r[C.id]), disp: String(r[C.shop] || ''), user: ig, method: String(r[C.how] || 'Instagram'),
      country: String(r[C.country] || ''), kind: String(r[C.kind] || ''), site: /^https?:/.test(String(r[C.url])) && !/instagram\.com/i.test(String(r[C.url])) ? String(r[C.url]) : '',
      mail: String(r[C.mail] || '').trim(), phone: C.phone >= 0 ? String(r[C.phone] || '') : '', text: String(r[C.text] || ''), tno: String(r[C.tno] || ''),
      subj: String(subj[String(r[C.tno] || '').trim()] || '').replace(/\{SHOP\}/g, String(r[C.shop] || '')),
      list: cmList_(r, C), left: due ? cmDiff_(due, today) : 0 });
  });
  cards.sort(function (a, b) { return a.left - b.left; });
  var st = cmPlusPending_(cmStats_(P.name), M, today);
  var ig = T.body[CM.IG_TPL] && P.en ? T.body[CM.IG_TPL].replace(/\{NAME\}/g, P.en.trim()) : '';   // 英語の名前が無い人は今までどおり専用スプシの文章
  return { ok: true, name: P.name, en: P.en, ig: ig, igNo: ig ? CM.IG_TPL : '', today: today, perDay: P.perDay, goal: CM.GOAL, stats: st, cards: cards,
    reasons: M.reasons.length ? M.reasons : ['抹茶・カフェと関係ない', 'お店がない・閉店', '連絡先が見つからない', 'インスタしかない', '前に自分で送った', '送れない国', 'その他（メモに書く）'],
    mp: cmMp_(P.name), sheet: 'https://docs.google.com/spreadsheets/d/' + P.sheetId + '/edit' };
}

// 「自分」タブのこれまでの数字・グループ・Discord：抹茶の個人ページ（cheers-mypage/matcha/?p=鍵、菊地さんのMacが毎朝作る）の鍵を本人にだけ返す
// 鍵は (元データ)「個人ページURL」タブのC列（2026-11-18 Claudeが記入。新しい人はMacの tokens.json に鍵ができたら足す）
function cmMp_(name) {
  try {
    var c = CacheService.getScriptCache(), k = 'cm_mp1', v = c.get(k), map;
    if (v) map = JSON.parse(v);
    else {
      map = {};
      var sh = SpreadsheetApp.openById(CM.MASTER_ID).getSheetByName(CM.URL_TAB);
      sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 3).getValues().forEach(function (r) {
        var m = String(r[2] || '').match(/[?&]p=([A-Za-z0-9_-]{16,})/); if (r[0] && m) map[cmNorm_(r[0])] = m[1];
      });
      c.put(k, JSON.stringify(map), 21600);
    }
    return map[cmNorm_(name)] || '';
  } catch (e) { return ''; }
}

function cmSet_(P, req, kind) {
  var j = cmBatch_(P, [Object.assign({}, req, { a: kind })]);
  if (!j.ok) return j;
  var r = j.res[0] || { ok: false, error: 'id' };
  return r.ok ? { ok: true, kind: 'ok', row: r.row, qs: j.qs } : { ok: false, error: r.error };
}

// まとめて書く：専用スプシを1回だけ読んで、送信済み・送らないを書く → 送信済みがあれば、その場で Customer List などへの記入を頼む
function cmBatch_(P, ops) {
  ops = (Array.isArray(ops) ? ops : []).slice(0, 60);
  if (!ops.length) return { ok: true, res: [] };
  var lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) return { ok: false, error: 'busy' };
  var res = [], anySent = false;
  try {
    var M = cmMy_(P), C = M.C, at = {};
    M.v.forEach(function (r, i) { var id = String(r[C.id] || '').trim(); if (id) at[id] = i; });
    ops.forEach(function (o) {
      var id = String(o.id || '').trim(), i = at[id];
      if (i == null) { res.push({ id: id, ok: false, error: 'id' }); return; }
      var row = i + 3, now = String(M.v[i][C.st]).trim(), kind = o.a === 'skip' ? 'skip' : 'sent';
      if (now !== '未送信') {   // もう同じ操作が入っている（送り直し）は成功あつかい
        var same = (kind === 'sent' && now === '送信完了') || (kind === 'skip' && now === 'あえて送らない');
        res.push(same ? { id: id, ok: true, row: row, again: true } : { id: id, ok: false, error: 'state' }); return;
      }
      if (kind === 'sent') {
        var how = ['Instagram', 'メール', 'お問合せフォーム'].indexOf(o.method) >= 0 ? o.method : '';
        if (how && C.how >= 0) M.sh.getRange(row, C.how + 1).setValue(how);
        // インスタは T10 で送るので、専用スプシの「1通目の文章」「文章の番号」も T10 に直す（台帳・返信率が正しい番号で数えられるように）
        if (how === 'Instagram' && o.tno === CM.IG_TPL && C.tno >= 0 && String(M.v[i][C.tno]).trim() !== CM.IG_TPL) {
          var T = cmTpls_(), body = T.body[CM.IG_TPL];
          if (body && P.en) {
            if (C.text >= 0) M.sh.getRange(row, C.text + 1).setValue(body.replace(/\{NAME\}/g, P.en.trim()).replace(/\{SHOP\}/g, String(M.v[i][C.shop] || '')));
            M.sh.getRange(row, C.tno + 1).setValue(CM.IG_TPL);
          }
        }
        M.sh.getRange(row, C.st + 1).setValue('送信完了');
        M.v[i][C.st] = '送信完了'; anySent = true;
      } else {
        var why = String(o.reason || '').slice(0, 60);
        if (M.reasons.length && M.reasons.indexOf(why) < 0) why = M.reasons[M.reasons.length - 1];
        if (C.why >= 0 && why) M.sh.getRange(row, C.why + 1).setValue(why);
        var note = String(o.note || '').slice(0, 80);
        if (note && C.memo >= 0) M.sh.getRange(row, C.memo + 1).setValue((String(M.v[i][C.memo] || '') ? M.v[i][C.memo] + ' / ' : '') + note);
        M.sh.getRange(row, C.st + 1).setValue('あえて送らない');
        M.v[i][C.st] = 'あえて送らない';
      }
      res.push({ id: id, ok: true, row: row });
    });
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return { ok: true, res: res, qs: anySent ? cmQuickSig_(P.name) : null };
}

// 記入のお願い券：(元データ)側が同じ CMQ_SECRET で署名を確かめる（15分だけ有効）
function cmQuickSig_(name) {
  var pr = PropertiesService.getScriptProperties(), url = pr.getProperty('CMQ_URL'), sec = pr.getProperty('CMQ_SECRET');
  if (!url || !sec) return null;
  var t = String(Date.now()), raw = Utilities.computeHmacSha256Signature(name + '|' + t, sec, Utilities.Charset.UTF_8);
  var sig = raw.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  return { u: url, n: name, t: t, s: sig };
}

// 自分の数字：配布台帳（送信完了日・文章の番号・Customer List のID）＋ Customer List の返信
// 台帳と Customer List は大きいので、全員分をまとめて1回で計算してキャッシュに置く（cmWarm が10分ごとに作り直す）
// 文字コードを UTF-8 と指定しないと日本語の名前が同じ値になり、ほかの人の数字と入れ替わる（2026-11-18 修正）
function cmStatKey_(name) { return 'cmst:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, cmNorm_(name), Utilities.Charset.UTF_8)).slice(0, 16); }
function cmStats_(name) {
  var hit = CacheService.getScriptCache().get(cmStatKey_(name));
  if (hit) return JSON.parse(hit);
  var all = cmStatsAll_();
  return all[cmNorm_(name)] || cmStatOne_([], {}, cmToday_());
}
function cmStatsAll_() {
  var today = cmToday_();
  var lg = SpreadsheetApp.openById(CM.MASTER_ID).getSheetByName(CM.LEDGER_TAB);
  var lv = lg.getLastRow() > 1 ? lg.getRange(2, 1, lg.getLastRow() - 1, 15).getValues() : [];
  var by = {};
  lv.forEach(function (r) { if (String(r[11]).trim() !== '送信完了') return; var k = cmNorm_(r[2]); (by[k] || (by[k] = [])).push(r); });   // r[0]＝配布ID
  var dest = SpreadsheetApp.openById(CM.MASTER_ID).getSheetByName(CM.DEST_TAB).getRange('A2:A').getValues();
  dest.forEach(function (r) { var k = cmNorm_(r[0]); if (k && !by[k]) by[k] = []; });
  var reply = cmReplies_(), out = {}, put = {};
  Object.keys(by).forEach(function (k) { out[k] = cmStatOne_(by[k], reply, today); put[cmStatKey_(k)] = JSON.stringify(out[k]); });
  try { CacheService.getScriptCache().putAll(put, CM.CACHE_MIN * 60); } catch (e) { console.error(e); }
  return out;
}
function cmStatOne_(mine, reply, today) {
  var month = today.slice(0, 7), byDay = {}, byMsg = {}, rep = 0, ids = [];
  mine.forEach(function (r) {
    var did = String(r[0] || '').trim(); if (did) ids.push(did);
    var d = cmDate_(r[12]) || cmDate_(r[1]); if (d) byDay[d] = (byDay[d] || 0) + 1;
    var t = String(r[10] || '').trim() || '—', got = !!reply[String(r[14] || '').trim()];
    var b = byMsg[t] || (byMsg[t] = { n: 0, reply: 0 }); b.n++; if (got) { b.reply++; rep++; }
  });
  var days = [];
  for (var i = 13; i >= 0; i--) { var d = cmAddDays_(today, -i); days.push({ d: d.slice(5), n: byDay[d] || 0 }); }
  var streak = 0, d0 = byDay[today] ? today : cmAddDays_(today, -1);
  while (byDay[d0]) { streak++; d0 = cmAddDays_(d0, -1); }
  var monthN = 0; Object.keys(byDay).forEach(function (d) { if (d.slice(0, 7) === month) monthN += byDay[d]; });
  return { total: mine.length, month: monthN, today: byDay[today] || 0, todayLedger: byDay[today] || 0, reply: rep,
    replyRate: mine.length ? Math.round(rep / mine.length * 1000) / 10 : 0, streak: streak, days: days, byMsg: byMsg, ids: ids };
}
// 台帳の数（覚えておいた分）に、専用スプシで「送信完了」なのにまだ入っていない行を足す（2026-12-10）
//   入っているかは配布IDで見る（st.ids＝台帳で送信完了の配布ID）。日付は記入欄の「✓ 12/10 記入」の日、まだ記入されていなければ今日。
//   以前は「今日」にだけ足していて、累計・今月は毎時の記入（夜1〜5時は止まる）＋数字の作り直し（10分ごと）が済むまで増えなかった＝合計が実際より少なく見えた
function cmPlusPending_(st, M, today) {
  var C = M.C, have = {}, add = {};
  (st.ids || []).forEach(function (d) { have[d] = 1; });
  M.v.forEach(function (r) {
    if (String(r[C.st]).trim() !== '送信完了') return;
    var id = String(r[C.id] || '').trim(); if (!id || have[id]) return;
    var mk = C.cl >= 0 ? String(r[C.cl] || '') : '', m = mk.match(/^✓\s*(\d{1,2})\/(\d{1,2})/), d = today;
    if (m) { var y = +today.slice(0, 4), mo = +m[1]; if (mo > +today.slice(5, 7)) y--; d = y + '/' + ('0' + mo).slice(-2) + '/' + ('0' + m[2]).slice(-2); }
    add[d] = (add[d] || 0) + 1;
  });
  var n = 0; Object.keys(add).forEach(function (d) { n += add[d]; });
  var o = JSON.parse(JSON.stringify(st)); delete o.ids;
  o.pending = n;
  if (!n) return o;
  o.total += n;
  Object.keys(add).forEach(function (d) {
    if (d.slice(0, 7) === today.slice(0, 7)) o.month += add[d];
    if (d === today) o.today += add[d];
    (o.days || []).forEach(function (x) { if (today.slice(0, 5) + x.d === d) x.n += add[d]; });
  });
  var byDay = {}; (o.days || []).forEach(function (x) { byDay[x.d] = x.n; });
  var streak = 0, k = (o.days || []).length - 1; if (k >= 0 && !o.days[k].n) k--;
  while (k >= 0 && o.days[k].n) { streak++; k--; }
  if (streak && k < 0) streak = Math.max(streak, o.streak || 0);   // 14日より前から続いている人は前の数を使う
  o.streak = Math.max(o.streak || 0, streak);
  return o;
}

// 10分ごと（cmSetupTrigger で作る）：全員分の数字を先に作っておく（ページを開いたときに待たせない）
function cmWarm() { cmStatsAll_(); }
function cmSetupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cmWarm') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cmWarm').timeBased().everyMinutes(10).create();
  cmWarm();
}

// Customer List：返信（K列）が入っている管理ID
function cmReplies_() {
  var sh = SpreadsheetApp.openById(CM.LIST_ID).getSheetByName(CM.LIST_TAB), n = sh.getLastRow() - 1, out = {};
  if (n < 1) return out;
  var ids = sh.getRange(2, 1, n, 1).getValues(), rep = sh.getRange(2, 11, n, 1).getValues();
  for (var i = 0; i < n; i++) if (String(rep[i][0]).trim() !== '') out[String(ids[i][0]).trim()] = 1;
  return out;
}

// さがす：Customer List の D列（URL）と I列（Instagram）にそのユーザー名がいるか
function cmCheck_(name, req) {
  var u = cmUser_(req.q); if (!u) return { ok: false, error: 'q' };
  var sh = SpreadsheetApp.openById(CM.LIST_ID).getSheetByName(CM.LIST_TAB), n = sh.getLastRow() - 1;
  var v = n > 0 ? sh.getRange(2, 1, n, 9).getValues() : [];
  for (var i = v.length - 1; i >= 0; i--) {
    if (cmUser_(v[i][8]) === u || cmUser_(v[i][3]) === u) {
      var by = String(v[i][2] || '').trim();
      return { ok: true, user: u, kind: cmNorm_(by) === cmNorm_(name) ? 'mine' : 'others', by: by, date: cmDate_(v[i][1]), disp: String(v[i][4] || '') };
    }
  }
  return { ok: true, user: u, kind: 'new', list: 'https://docs.google.com/spreadsheets/d/' + CM.LIST_ID + '/edit#gid=0' };
}

// ================= 最初に1回・人が増えたとき =================
// cmIssueKeys：配布先の全員に合言葉を作り、(元データ) の「個人ページURL」タブに 名前・URL を書く（もう持っている人は同じURLのまま）
function cmIssueKeys() { cmAutoNew(); }   // 2026-11-21〜 今までの行（C列の鍵も）を消さずに、新しい人だけ下に足す

// 動作確認（エディタで実行）：配布先の最初の人の画面データをログに出す（書きこみはしない）
function cmTestMe() {
  var v = SpreadsheetApp.openById(CM.MASTER_ID).getSheetByName(CM.DEST_TAB).getRange(2, 1).getValue();
  var P = cmPerson_(v), j = cmMe_(P);
  console.log(P.name + '：カード ' + j.cards.length + '件・今日 ' + j.stats.today + '・今月 ' + j.stats.month + '・累計 ' + j.stats.total + '・返信 ' + j.stats.reply);
  if (j.cards[0]) console.log(JSON.stringify(j.cards[0]).slice(0, 400));
}


// 専用スプシ「見込み顧客リスト」の1行目（結合A1）に「Matcha Go!はこちら」（本人の個人ページURL）を入れる。もう入っている人は飛ばす（2026-11-18）
function cmLinkAll() {
  var m = SpreadsheetApp.openById(CM.MASTER_ID);
  var urls = {};
  m.getSheetByName(CM.URL_TAB).getDataRange().getValues().slice(1).forEach(function (r) { if (r[0] && r[1]) urls[cmNorm_(r[0])] = String(r[1]); });
  var dest = m.getSheetByName(CM.DEST_TAB).getDataRange().getValues().slice(1);
  var done = 0, skip = 0, ng = [];
  dest.forEach(function (r) {
    var name = String(r[0]).trim(), id = cmSheetId_(r[3]);
    if (!name || !id) return;
    var url = urls[cmNorm_(name)];
    if (!url) { ng.push(name + '(URLなし)'); return; }
    var res = cmLinkOne_(id, url);
    if (res === 'done') done++; else if (res === 'skip') skip++; else ng.push(name + '(' + res + ')');
  });
  Logger.log('入れた ' + done + '人・もう入っていた ' + skip + '人・できなかった ' + ng.length + '人 ' + ng.join(' / '));
}

// 1人分：A1 にリンクを入れる。戻り値 'done'（入れた）・'skip'（もう入っていた）・それ以外はできなかった理由
function cmLinkOne_(sheetId, url) {
  var H = 'Matcha Go!はこちら', S = '（スマホで1件ずつ送れる、あなた専用のページ）\n';
  var B = '毎朝、新しい会社が届きます。送ったら「ステータス」を「送信完了」に（Customer List へは1時間以内に自動で記入）。送らない会社は「あえて送らない」＋右端の「送らない理由」（その他はメモに一言）。3日たっても送らなかった会社は、ほかのメンバーに回ります。';
  try {
    var sh = SpreadsheetApp.openById(sheetId).getSheetByName(CM.MY_TAB);
    if (!sh) return 'タブなし';
    var c = sh.getRange(1, 1);
    if (String(c.getValue()).indexOf(H) === 0) return 'skip';
    var base = SpreadsheetApp.newTextStyle().setFontSize(11).setBold(false).setUnderline(false).setForegroundColor('#1F3864').build();
    var rt = SpreadsheetApp.newRichTextValue().setText(H + S + B)
      .setTextStyle(0, (H + S + B).length, base)
      .setTextStyle(0, H.length, SpreadsheetApp.newTextStyle().setFontSize(20).setBold(true).setUnderline(true).setForegroundColor('#2E86D6').build())
      .setLinkUrl(0, H.length, url)
      .setTextStyle(H.length, H.length + S.length, SpreadsheetApp.newTextStyle().setFontSize(11).setBold(true).setForegroundColor('#1F3864').build())
      .build();
    c.setRichTextValue(rt);
    sh.setRowHeight(1, 90);
    return 'done';
  } catch (e) { return e.message; }
}

// ===== 新しい人に自動で作って配る（2026-11-21〜・1時間ごと。cmSetupAutoNew で動かす） =====
// 1. 配布先に専用スプシ付きで載った人に合言葉を作り、「個人ページURL」タブの下に足す（今までの行・URLは変えない）
// 2. C列（抹茶の個人ページ＝自分タブの数字）が空の人は、運営用スプシ「抹茶 個人の数字（運営用）」一覧の「本人用ページ」から写す（Macが毎朝作る）
// 3. 専用スプシ「見込み顧客リスト」A1 に「Matcha Go!はこちら」リンクを入れる（入れ終わった人は CM_LINKED に覚えて次から開かない。
//    タブがまだ無い＝配布がまだの人は、次の回にもう一度ためす）
var CM_OPS_ID = '1awy4Crek8oZGcMELWCmR1_n33TEJsCyj39aFRhjRcGs';   // 抹茶 個人の数字（運営用）
function cmAutoNew() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var keys = cmKeys_(), byName = {};
    Object.keys(keys).forEach(function (k) { byName[cmNorm_(keys[k])] = k; });
    var ss = SpreadsheetApp.openById(CM.MASTER_ID);
    var dest = ss.getSheetByName(CM.DEST_TAB).getDataRange().getValues().slice(1);
    var sh = ss.getSheetByName(CM.URL_TAB);
    if (!sh) { sh = ss.insertSheet(CM.URL_TAB); sh.getRange(1, 1, 1, 3).setValues([['受講生', '個人ページURL（本人だけに渡す）', '抹茶の個人ページ（自分タブの数字・本人だけ）']]); sh.setFrozenRows(1); }
    var last = sh.getLastRow(), rows = last > 1 ? sh.getRange(2, 1, last - 1, 3).getValues() : [];
    var inTab = {}; rows.forEach(function (r, i) { if (r[0]) inTab[cmNorm_(r[0])] = i; });

    // 1. 新しい人
    var add = [], added = [];
    dest.forEach(function (r) {
      var name = String(r[0] || '').trim(), n = cmNorm_(name);
      if (!name || !cmSheetId_(r[3]) || inTab[n] !== undefined) return;
      var k = byName[n];
      if (!k) { k = Utilities.getUuid().replace(/-/g, '').slice(0, 24); keys[k] = name; byName[n] = k; }
      inTab[n] = rows.length + add.length; add.push([name, CM.APP_BASE + k, '']); added.push(name);
    });
    if (add.length) {
      props.setProperty('CM_KEYS', JSON.stringify(keys));
      sh.getRange(last + 1, 1, add.length, 3).setValues(add);
      rows = rows.concat(add);
    }

    // 2. C列が空の人に、運営用スプシから本人用ページを写す
    var filled = [];
    if (rows.some(function (r) { return r[0] && !r[2]; })) {
      var mp = {};
      try {
        var o = SpreadsheetApp.openById(CM_OPS_ID).getSheetByName('一覧'), ol = o.getLastRow();
        if (ol >= 6) o.getRange(6, 1, ol - 5, 4).getValues().forEach(function (r) { if (r[0] && /[?&]p=/.test(String(r[3]))) mp[cmNorm_(r[0])] = String(r[3]); });
      } catch (e) { console.warn('運営用スプシ：' + e.message); }
      rows.forEach(function (r, i) {
        if (!r[0] || r[2]) return; var u = mp[cmNorm_(r[0])]; if (!u) return;
        sh.getRange(i + 2, 3).setValue(u); r[2] = u; filled.push(String(r[0]));
      });
      if (filled.length) CacheService.getScriptCache().remove('cm_mp1');
    }

    // 3. 専用スプシにリンクを入れる
    var linked = {}; try { linked = JSON.parse(props.getProperty('CM_LINKED') || '{}'); } catch (e) {}
    var url = {}; rows.forEach(function (r) { if (r[0] && r[1]) url[cmNorm_(r[0])] = String(r[1]); });
    var done = [], wait = [];
    dest.forEach(function (r) {
      var name = String(r[0] || '').trim(), n = cmNorm_(name), id = cmSheetId_(r[3]);
      if (!name || !id || !url[n] || linked[n] === id) return;
      var res = cmLinkOne_(id, url[n]);
      if (res === 'done' || res === 'skip') { linked[n] = id; if (res === 'done') done.push(name); }
      else wait.push(name + '(' + res + ')');
    });
    props.setProperty('CM_LINKED', JSON.stringify(linked));
    console.log('新しい人 ' + added.length + (added.length ? '：' + added.join('・') : '') +
      '／自分タブの鍵を写した ' + filled.length + (filled.length ? '：' + filled.join('・') : '') +
      '／リンクを入れた ' + done.length + (done.length ? '：' + done.join('・') : '') +
      '／まだ入れられない ' + wait.length + (wait.length ? '：' + wait.join('・') : ''));
  } finally { lock.releaseLock(); }
}
function cmSetupAutoNew() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cmAutoNew') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cmAutoNew').timeBased().everyHours(1).create();
  cmAutoNew();
}
