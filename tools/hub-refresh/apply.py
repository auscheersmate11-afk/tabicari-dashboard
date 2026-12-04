#!/usr/bin/env python3
"""運営ハブの自動更新：集めた数字を data ファイルに書き込む。

  python3 tools/hub-refresh/apply.py --dir <集めたファイルのフォルダ>

フォルダの中身（あるものだけ使う。無いものはその部分を変えない）:
  sheets.json        sheets.js の結果（報酬・売上・成約数）
  apify_runs.json    apify_runs.js の結果（日ごとの使用額）
  apify_invoices.txt Apify の Billing > Invoices ページのテキスト
  apify_period.txt   Apify の Billing > Current period ページのテキスト
  coconala_closed.txt / coconala_open.txt  ココナラ 取引管理（購入）の「完了」「取引中」ページのテキスト

書き換えるファイル: list/apify.json, cost/data.json, sales/data.json（tabi.wonBase だけ）
個人名は書かない（公開リポジトリ）。
"""
import argparse, datetime as dt, json, os, re, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
JST = dt.timezone(dt.timedelta(hours=9))
now = dt.datetime.now(JST)
TODAY = now.strftime('%Y-%m-%d')
MON = {m: i + 1 for i, m in enumerate(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])}


def rd(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def load(p):
    return json.loads(rd(p))


def save(p, d):
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write('\n')


def en_date(s):  # "Dec 11, 2026" → 2026-12-11
    m = re.match(r'([A-Z][a-z]{2})\w* (\d{1,2}), (\d{4})', s.strip())
    return '%s-%02d-%02d' % (m.group(3), MON[m.group(1)], int(m.group(2))) if m else ''


def add_days(s, n):
    return (dt.date.fromisoformat(s) + dt.timedelta(days=n)).isoformat()


INV_LABEL = {'First': '初回', 'Overage': '超過分', 'Change': 'Scaleプランへ変更', 'Regular': '月額（前払い$199）'}
INV_ITEM = {'First': '初回の支払い', 'Overage': '使いすぎ分（超過）', 'Change': 'プラン変更（月の前払い枠）', 'Regular': '月額プラン（前払い枠 $199）'}


def parse_invoices(t):
    out = []
    for m in re.finditer(r'#\d+\s+([\d.]+)\s*USD\s+(\d{4}-\d{2}-\d{2}).*?\b(Paid|Unpaid|Pending|Overdue|Failed|Void)\b.*?Subscription \((\w+)\)', t, re.S):
        if m.group(3) == 'Void':
            continue
        out.append((m.group(2), round(float(m.group(1)), 2), m.group(4)))
    return sorted(out)


def parse_period(t):
    r = {}
    m = re.search(r'usage in current billing period:\s*\$([\d,.]+)', t)
    if m: r['used'] = float(m.group(1).replace(',', ''))
    m = re.search(r'Remaining prepaid usage\s*\$([\d,.]+)', t)
    if m: r['left'] = float(m.group(1).replace(',', ''))
    m = re.search(r'Billing period:\s*([A-Z][a-z]{2} \d{1,2}, \d{4})\s*-\s*([A-Z][a-z]{2} \d{1,2}, \d{4})', t)
    if m:
        r['from'], r['to'] = en_date(m.group(1)), en_date(m.group(2))
        r['next'] = add_days(r['to'], 1)
    return r


def parse_coconala(t):
    """「◯◯円 … 購入日： 2026/11/30」の組を拾う（キャンセルタブは読まない）。サービス名は金額の前の行から。"""
    out = []
    lines = [l.strip() for l in t.splitlines()]
    for i, l in enumerate(lines):
        m = re.match(r'購入日：\s*(\d{4})/(\d{1,2})/(\d{1,2})', l)
        if not m:
            continue
        date = '%s-%02d-%02d' % (m.group(1), int(m.group(2)), int(m.group(3)))
        yen, title = None, ''
        for j in range(i - 1, max(-1, i - 12), -1):
            mm = re.match(r'^([\d,]+)円$', lines[j])
            if mm and yen is None:
                yen = int(mm.group(1).replace(',', ''))
                # サービス名＝この注文ブロックの先頭（金額より前で「フォロワー」を含む最初の行）
                for k in range(j - 1, max(-1, j - 8), -1):
                    if re.search(r'フォロワー|Instagram|インスタ', lines[k]):
                        title = lines[k]
                break
        if yen:
            out.append({'date': date, 'yen': yen, 'title': title})
    return out


def coconala_item(title):
    t = title
    m = re.search(r'(\d[\d,]*)\s*人', t)
    if '複数' in t or '振り分け' in t:
        return '外国人フォロワー増加（複数アカウントに振り分け）'
    if m:
        return ('外国人フォロワー ' if '外国人' in t else 'フォロワー ') + m.group(1) + '人'
    return 'フォロワー増加'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', required=True)
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    D = lambda n: os.path.join(a.dir, n)
    has = lambda n: os.path.exists(D(n)) and os.path.getsize(D(n)) > 0
    log = []

    # ---------- Apify → list/apify.json ----------
    pa = os.path.join(ROOT, 'list', 'apify.json')
    A = load(pa)
    if has('apify_runs.json'):
        r = load(D('apify_runs.json'))
        use = dict((d, v) for d, v in A['use'])
        newd = sorted(r.get('use', {}))
        if newd:
            # Runs 一覧は古い実行から消えていくので、取れた範囲の最初の日は「増えたときだけ」上書き
            for d in newd:
                v = round(r['use'][d], 2)
                if d == newd[0] and d in use and v < use[d]:
                    continue
                if d >= '2026-11-01':
                    use[d] = v
            A['use'] = [[d, use[d]] for d in sorted(use)]
            A['use_until'] = max(A.get('use_until', ''), newd[-1], TODAY if r.get('runs') is not None else '')
            if A['use_until'] > TODAY: A['use_until'] = TODAY
            log.append('apify use: %d日分（最新 %s）' % (len(newd), newd[-1]))
    if has('apify_invoices.txt'):
        inv = parse_invoices(rd(D('apify_invoices.txt')))
        if inv:
            A['invoices'] = [[d, v, INV_LABEL.get(k, k), k] for d, v, k in inv]
            log.append('apify invoices: %d件 合計$%.2f' % (len(inv), sum(v for _, v, _ in inv)))
    if has('apify_period.txt'):
        p = parse_period(rd(D('apify_period.txt')))
        if p.get('used') is not None:
            q = A.setdefault('period', {})
            q.update(p)
            q.setdefault('plan', 199)
            log.append('apify period: %s〜%s 使用$%.2f 残り$%.2f' % (q.get('from'), q.get('to'), q.get('used', 0), q.get('left', 0)))
    A['updated'] = now.strftime('%Y-%m-%d %H:%M')
    if not a.dry: save(pa, A)

    # ---------- cost/data.json ----------
    pc = os.path.join(ROOT, 'cost', 'data.json')
    C = load(pc)
    # Apify の請求書（請求日の月）と使用額（月ごと）
    C['apify'] = [{'date': x[0], 'usd': x[1], 'item': INV_ITEM.get(x[3], x[2]) if len(x) > 3 else x[2]} for x in A['invoices']]
    mu = {}
    for d, v in A['use']:
        mu[d[:7]] = round(mu.get(d[:7], 0) + v, 2)
    C['apifyUsage'] = [{'month': m, 'usd': mu[m], 'note': '日別の使用額の合計（Apify Runs）'} for m in sorted(mu)]
    if has('coconala_closed.txt') or has('coconala_open.txt'):
        got = []
        for n in ('coconala_closed.txt', 'coconala_open.txt'):
            if has(n): got += parse_coconala(rd(D(n)))
        old = {(o['date'], o['yen']): o for o in C['coconala']}
        seen = set()
        for o in got:
            k = (o['date'], o['yen'])
            if k in seen: continue
            seen.add(k)
            if k not in old:
                C['coconala'].append({'date': o['date'], 'yen': o['yen'], 'item': coconala_item(o['title'])})
                log.append('ココナラ 追加: %s ¥%s' % k)
        C['coconala'].sort(key=lambda o: o['date'])
    if has('sheets.json'):
        S = load(D('sheets.json'))
        for m, p in S.get('payout', {}).items():
            q = {k: p.get(k, 0) for k in ('send', 'sendCount', 'apo', 'apoCount', 'won', 'wonCount')}
            if p.get('wonNote'): q['wonNote'] = p['wonNote']
            if p.get('partial'): q['partial'] = True
            C['payout'][m] = q
        # 前の月は締まったので partial を外す
        for m, q in C['payout'].items():
            if m < TODAY[:7]: q.pop('partial', None)
        if S.get('sales') is not None:
            C['sales'] = [{
                'date': s['date'], 'yen': s['yen'], 'paid': s['paid'],
                'cm': s['cm'], 'cmPaid': s['cmPaid'], 'lib': s['lib'], 'libPaid': s['libPaid'],
                'status': '入金済み' if s['paid'] >= s['yen'] else '残りの入金待ち（' + s.get('plan', '') + '）' if s.get('plan') else '残りの入金待ち'
            } for s in sorted(S['sales'], key=lambda s: s['date'])]
        log.append('報酬・売上: ' + ', '.join('%s ¥%s' % (m, p['send'] + p['apo'] + p['won']) for m, p in sorted(S.get('payout', {}).items())))
    C['updated'] = TODAY
    if not a.dry: save(pc, C)

    # ---------- sales/data.json（今月より前の旅キャリ成約数） ----------
    if has('sheets.json'):
        ps = os.path.join(ROOT, 'sales', 'data.json')
        Sa = load(ps)
        wb = load(D('sheets.json')).get('wonBase') or {}
        Sa['tabi'].setdefault('wonBase', {}).update(wb)
        Sa['updated'] = TODAY
        if not a.dry: save(ps, Sa)

    print('\n'.join(log) or '変更なし')


if __name__ == '__main__':
    main()
