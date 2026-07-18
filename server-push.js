import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

function tokyoDateKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export async function sendScheduledPush(request, response, slot) {
  response.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.authorization !== `Bearer ${secret}`) return response.status(401).json({ error: "Unauthorized" });

  const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) return response.status(500).json({ error: `Missing: ${missing.join(", ")}` });

  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const enabledColumn = slot === "morning" ? "morning_enabled" : "evening_enabled";
  const lastColumn = slot === "morning" ? "last_morning_date" : "last_evening_date";
  const today = tokyoDateKey();

  const { data: settings, error } = await admin
    .from("notification_settings")
    .select(`user_id,${enabledColumn},${lastColumn},due_enabled`)
    .eq(enabledColumn, true);
  if (error) return response.status(500).json({ error: error.message });

  let sent = 0;
  let removed = 0;
  for (const setting of settings || []) {
    if (setting[lastColumn] === today) continue;
    const { data: subscriptions } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", setting.user_id);
    let dueText = "";
    if (slot === "morning" && setting.due_enabled) {
      const { data: appRow } = await admin.from("app_states").select("state").eq("user_id", setting.user_id).maybeSingle();
      const quests = appRow?.state?.quests || [];
      const dueCount = quests.filter(q => q.recurrence === "none" && !(q.completions || []).length && q.due && q.due <= today).length;
      if (dueCount) dueText = ` 期限到来のクエストが${dueCount}件あります。`;
    }
    const payload = JSON.stringify(slot === "morning" ? {
      title: "QUEST FORGE｜今日の冒険",
      body: `今日の作戦を確認し、最初の5分クエストを選びましょう。${dueText}`,
      tag: `qf-morning-${today}`,
      url: "/#planner"
    } : {
      title: "QUEST FORGE｜冒険記録",
      body: "今日の進捗を記録し、明日の最初の一手を決めましょう。",
      tag: `qf-evening-${today}`,
      url: "/#review"
    });

    for (const subscription of subscriptions || []) {
      try {
        await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth }
        }, payload, { TTL: 3600 });
        sent += 1;
      } catch (pushError) {
        if ([404, 410].includes(pushError.statusCode)) {
          await admin.from("push_subscriptions").delete().eq("id", subscription.id);
          removed += 1;
        } else {
          console.error(pushError);
        }
      }
    }
    await admin.from("notification_settings").update({ [lastColumn]: today, updated_at: new Date().toISOString() }).eq("user_id", setting.user_id);
  }

  return response.status(200).json({ ok: true, slot, date: today, sent, removed });
}
