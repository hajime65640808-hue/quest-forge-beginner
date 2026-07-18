# QUEST FORGE Beginner Edition

目標をクエストへ変え、XP・レベル・ゴールド・ボスHP・報酬で行動を続けるRPG型タスク管理アプリです。

## この版の特徴

- 初回セットアップ診断画面：`/setup.html`
- Supabase・OpenAI・通知設定を日本語で自動判定
- 秘密鍵をブラウザへ表示しない安全設計
- AIによる目標分解
- 複数プロジェクト、クエスト、サブタスク
- XP、レベル、ゴールド、宝箱、スキルツリー
- 集中タイマー、週間レビュー、バックアップ・復元
- Supabaseクラウド同期、PWA、プッシュ通知

## GitHubへアップロードするもの

このフォルダの**中身をすべて**アップロードしてください。ZIPファイルそのものではなく、展開後のファイルをアップロードします。

## Vercelに登録する必須環境変数

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
OPENAI_API_KEY
OPENAI_MODEL
```

`OPENAI_MODEL` は利用できるモデル名を指定してください。

## 通知を使う場合の追加環境変数

```text
VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY
VAPID_SUBJECT
CRON_SECRET
```

通知は後から設定できます。通知未設定でも、アプリ本体は利用できます。

## 公開後の確認

Vercelで公開したURLの末尾に `/setup.html` を付けて開きます。

```text
https://あなたの公開URL.vercel.app/setup.html
```

すべて正常なら「QUEST FORGEを開始」ボタンが有効になります。

## セキュリティ

- `SUPABASE_SERVICE_ROLE_KEY` と `OPENAI_API_KEY` はGitHubへ保存しません。
- 秘密鍵はVercelのEnvironment Variablesにだけ登録します。
- `.env` ファイルは公開しません。
