// 運営ハブの自動更新：Apify の Runs 一覧（https://console.apify.com/actors/runs）で実行。
// ページを全部めくって「開始日（このブラウザの時刻＝日本時間）ごとの使用額」を返す。結果を apify_runs.json に保存。
(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {}; const seen = new Set();
  for (let page = 0; page < 20; page++) {
    await wait(2500);
    [...document.querySelectorAll('tr')].forEach(tr => {
      const t = tr.innerText.replace(/\s+/g, ' ');
      const u = t.match(/\$([\d.]+)/), d = t.match(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/);
      if (!u || !d) return; const key = d[0] + u[0] + t.length; if (seen.has(key)) return; seen.add(key);
      out[d[1]] = Math.round(((out[d[1]] || 0) + +u[1]) * 100) / 100;
    });
    const next = [...document.querySelectorAll('button')].filter(b => /next/i.test(b.getAttribute('aria-label') || '')).pop();
    if (!next || next.disabled || next.getAttribute('aria-disabled') === 'true') break;
    next.click();
  }
  return JSON.stringify({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, runs: seen.size, use: out });
})()
