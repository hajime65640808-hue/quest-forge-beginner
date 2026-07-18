function env(name) {
  return Boolean(process.env[name] && String(process.env[name]).trim());
}

export default async function handler(_request, response) {
  response.setHeader("Cache-Control", "no-store, max-age=0");

  const checks = {
    supabaseUrl: env("SUPABASE_URL"),
    supabasePublishableKey: env("SUPABASE_ANON_KEY"),
    supabaseSecretKey: env("SUPABASE_SERVICE_ROLE_KEY"),
    openAiKey: env("OPENAI_API_KEY"),
    openAiModel: env("OPENAI_MODEL"),
    vapidPublicKey: env("VAPID_PUBLIC_KEY"),
    vapidPrivateKey: env("VAPID_PRIVATE_KEY"),
    vapidSubject: env("VAPID_SUBJECT"),
    cronSecret: env("CRON_SECRET")
  };

  let supabaseReachable = false;
  let supabaseMessage = "Supabaseの設定が不足しています。";

  if (checks.supabaseUrl && checks.supabasePublishableKey) {
    try {
      const url = `${String(process.env.SUPABASE_URL).replace(/\/$/, "")}/rest/v1/`;
      const result = await fetch(url, {
        headers: {
          apikey: process.env.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_ANON_KEY}`
        }
      });
      supabaseReachable = result.ok || result.status === 404;
      supabaseMessage = supabaseReachable
        ? "Supabaseへ接続できました。"
        : `Supabaseが応答しましたが、設定を確認してください（HTTP ${result.status}）。`;
    } catch (error) {
      supabaseMessage = `Supabaseへ接続できませんでした：${error.message}`;
    }
  }

  const requiredReady = checks.supabaseUrl && checks.supabasePublishableKey && checks.supabaseSecretKey && checks.openAiKey;
  const notificationsReady = checks.vapidPublicKey && checks.vapidPrivateKey && checks.vapidSubject && checks.cronSecret;

  response.status(200).json({
    appVersion: "4.0.0-beginner",
    ready: Boolean(requiredReady && supabaseReachable),
    notificationsReady: Boolean(notificationsReady),
    checks,
    connection: { supabaseReachable, supabaseMessage },
    note: "秘密鍵の値そのものは返していません。設定済みかどうかだけを確認しています。"
  });
}
