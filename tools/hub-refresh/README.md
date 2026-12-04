# 運営ハブの自動更新（毎日 5:47 日本時間）

運営ハブ（hub/）のタブのうち、スプレッドシートを直接読めない数字を毎日まとめて書き換える手順。
毎日の予定（スケジュール「運営ハブの数字を毎日更新」）がこの手順どおりに動く。

| タブ | 数字の出どころ | 更新のしかた |
|---|---|---|
| 運営ボード・DM・共有・リスト（残量/返信率） | 共有顧客リスト・抽出リスト | ページが開くたびに直接読む（5分ごと） |
| リスト（費用）・費用（リスト作成） | Apify | この手順 → `list/apify.json`・`cost/data.json` |
| 費用（フォロワー追加） | ココナラ 取引管理（購入） | この手順 → `cost/data.json` |
| 費用（報酬）・売上 | 通知ログ／入金・支払いステータス | この手順（`sheets.js`）→ `cost/data.json` |
| セールス逆算 | 共有顧客リスト（予定日もここから）／今月より前の成約数 | ページで直接＋この手順 → `sales/data.json` の `tabi.wonBase` |
| セールス逆算（広告経由の結果・営業代行） | 報告 | 手で更新（自動で拾える場所が無い） |

## 手順（Claude in Chrome を使う）

集めたものは作業用フォルダ（例 `/tmp/hub`）にファイルで置く。

1. **スプレッドシート**：Chrome で `https://docs.google.com/spreadsheets/d/1cgDzcJ_P4RCzTlCg28rYcr2MUzq62Wtp5VsPgCPcT3o/edit` を開き、`sheets.js` の中身の先頭に `await ` を付けて javascript_tool で実行 → 返ってきた JSON を `sheets.json` に保存。
2. **Apify 使用額**：`https://console.apify.com/actors/runs` を開き、`apify_runs.js` を同じように実行 → `apify_runs.json`。
3. **Apify 請求書**：`https://console.apify.com/billing/invoices` のページのテキスト（get_page_text）→ `apify_invoices.txt`。
4. **Apify 今の請求期間**：`https://console.apify.com/billing/current-period` のテキスト → `apify_period.txt`（「Platform usage in current billing period」が出るまで数秒待つ）。
5. **ココナラ**：`https://coconala.com/mypage/orders/closed` と `https://coconala.com/mypage/orders/open` のテキスト → `coconala_closed.txt`・`coconala_open.txt`（ココナラでは javascript_tool が使えないので get_page_text）。
6. `python3 tools/hub-refresh/apply.py --dir /tmp/hub` → 何が変わったかが表示される。
7. `git diff` で変な値（急に0・マイナス・桁違い）が無いか見る。問題なければ main に push。
8. 2〜3分後に公開ページ（`/list/apify.json` など）が新しい値になったことを確認。

取れなかったものはファイルを作らずに進める（その部分だけ前の値のまま）。ログインが切れているなど、同じ理由で取れない日が続くときだけ菊地さんに1行で知らせる。

## メモ
- gviz の `month()` は 0 始まり（sheets.js で +1 済み）。
- Apify の Runs 一覧は古い実行から消えるので、`apply.py` は取れた範囲の最初の日を「増えたときだけ」上書きする。10月分は Runs に残っていないので固定。
- 報酬の決まりは支払明細タブと同じ（初月は1通10円、12月からは500件で5,000円＋100件ごと1,000円、アポは月の件数で単価が決まる、成約は成約日の月に15,000円）。支払明細タブに載っている人だけ数える（明細書と同じ。菊地さん・グループ外の人は入らない）。
- 公開リポジトリなので、個人名・個人別の金額は書かない。
