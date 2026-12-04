// 運営ハブの自動更新：Google スプレッドシートから集計（Chrome で docs.google.com のタブを開いて javascript_tool で実行）
// 結果の JSON をそのまま sheets.json に保存して apply.py に渡す。個人名は返さない（集計だけ）。
(async () => {
  const LOG = '1cgDzcJ_P4RCzTlCg28rYcr2MUzq62Wtp5VsPgCPcT3o';   // 旅キャリ通知ログ＋支払明細
  const PAY = '1ZQI7cElwPBm0qP6pScRytvzdbuHagu84tQv7ak9oFF8';   // 入金/支払いステータス（OGJ共有用）
  const g = async (id, extra, q) => {
    const r = await fetch('/spreadsheets/d/' + id + '/gviz/tq?tqx=out:csv' + extra + (q ? '&tq=' + encodeURIComponent(q) : '') + '&_=' + Date.now());
    const t = await r.text(); if (/^\s*</.test(t)) throw new Error('not_csv ' + id); return csv(t);
  };
  const sh = (n) => '&sheet=' + encodeURIComponent(n);
  function csv(t) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) { const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c; }
    if (f || row.length) { row.push(f); rows.push(row); } return rows;
  }
  const num = (s) => +String(s || '').replace(/[¥,円\s]/g, '') || 0;
  const ym = (y, m0) => y + '-' + String(+m0 + 1).padStart(2, '0');   // gviz の month() は 0 始まり
  const ymd = (s) => { const m = String(s || '').match(/(\d{4})\D(\d{1,2})\D(\d{1,2})/); return m ? m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0') : ''; };

  // ① 送信（計算タブ：F=名前key, G=送信フラグ, A=日付）→ 人×月の件数（名前は番号に置き換え）
  // 支払明細に載っている人だけ数える（B=名前, N=送信の照合キー。報酬設定のアポインター一覧と同じ）
  const mem = (await g(LOG, sh('支払明細') + '&range=B9:N60&headers=0')).filter(r => r[0]);
  const memB = new Set(mem.map(r => r[0])), memN = new Set(mem.map(r => r[12]).filter(Boolean));
  const send = (await g(LOG, sh('計算'), 'select F, year(A), month(A), count(A) where G=1 and A is not null group by F, year(A), month(A)')).slice(1).filter(r => memN.has(r[0]));   // 支払明細に載っている人だけ（菊地さんは載っていない）
  const ids = {}; const sendRows = send.map(r => [ids[r[0]] ??= Object.keys(ids).length, ym(r[1], r[2]), num(r[3])]);
  // ② アポ（通知ログ：B=種類, G=ステータス, C=アポインター, A=受信日時）
  const apo = (await g(LOG, sh('通知ログ'), "select C, year(A), month(A), count(A) where B='アポ確定' and G='確定' group by C, year(A), month(A)")).slice(1).filter(r => memB.has(r[0]))
    .map(r => [ids[r[0]] ??= Object.keys(ids).length, ym(r[1], r[2]), num(r[3])]);
  // 報酬設定：A5:B10 アポ単価表、B18〜B21 送信報酬
  const set = await g(LOG, sh('報酬設定') + '&range=A5:B30&headers=0');
  const tier = set.slice(0, 6).map(r => [num(r[0]), num(r[1])]);
  const lab = (re) => { const r = set.find(x => re.test(x[0])); if (!r) throw new Error('報酬設定に ' + re + ' が無い'); return num(r[1]); };
  const sendRule = { min: lab(/報酬が出る件数/), base: lab(/500件の報酬/), per100: lab(/100件ごと/), first: lab(/初月/) };
  // ③ 成約（成約ログ：A=成約日, E=状態, F=報酬, G=確定日）
  const won = (await g(LOG, sh('成約ログ') + '&range=A1:G200', "select A, F, G where E='成約'")).slice(1)
    .map(r => [ymd(r[0]), num(r[1]), ymd(r[2])]).filter(r => r[0]);
  // 売上（旅キャリ経由の売上タブ：氏名の行より下。氏名は返さない）
  const st = await g(PAY, '&gid=1746000001&headers=0');
  const h = st.findIndex(r => r[0] === '氏名');
  const sales = st.slice(h + 1).filter(r => r[0] && ymd(r[2])).map(r => ({
    date: ymd(r[2]), yen: num(r[1]), paid: num(r[3]), plan: r[4] || '', seller: r[7] || '',
    cm: num(r[8]), cmPaid: num(r[9]), lib: num(r[10]), libPaid: num(r[11])
  }));
  // ---- 月ごとの報酬（支払明細タブと同じ決まり。送信は送った月、アポは受信した月、成約は成約日の月）----
  const now = new Date(Date.now() + 9 * 3600e3).toISOString(), today = now.slice(0, 10), cur = today.slice(0, 7);
  const P = {}; const get = (m) => P[m] ??= { send: 0, sendCount: 0, apo: 0, apoCount: 0, won: 0, wonCount: 0 };
  const first = {}; sendRows.forEach(([id, m]) => { if (m <= cur && (!first[id] || m < first[id])) first[id] = m; });
  const MERGE = '2026-11';   // 10月に始めた人の初月は11月（10月分も11月分にまとめて1通10円）
  sendRows.forEach(([id, m, n]) => {
    if (m > cur || m < '2026-10') return;
    const p = get(m); p.sendCount += n;
    const fm = first[id] < MERGE ? MERGE : first[id];
    if (m <= MERGE || m === fm) p.send += n * sendRule.first;   // 初月（と11月までの分）は1通10円
    else if (n >= sendRule.min) p.send += sendRule.base + Math.floor((n - sendRule.min) / 100) * sendRule.per100;
  });
  apo.forEach(([id, m, n]) => {
    if (m > cur || m < '2026-10') return;
    let unit = 0; tier.forEach(([k, v]) => { if (n >= k) unit = v; });
    const p = get(m); p.apoCount += n; p.apo += n * unit;
  });
  won.forEach(([d, yen, fix]) => {
    const m = d.slice(0, 7); if (m > cur) return;
    const p = get(m); p.wonCount++; p.won += yen;
    if (fix > today) p.wonNote = (+fix.slice(5, 7)) + '/' + (+fix.slice(8)) + 'に確定予定（成約日+30日）';
  });
  P[cur] && (P[cur].partial = true);
  const wonBefore = won.filter(([d]) => d.slice(0, 7) < cur).length;   // 今月より前の旅キャリ成約（セールス逆算の wonBase）
  return JSON.stringify({ at: now.slice(0, 16).replace('T', ' '), today, payout: P, wonBase: { [cur]: wonBefore }, sales });
})()
