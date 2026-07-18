/* QUEST FORGE - Goal Keeper (目標保持モード)
   既存のQUEST FORGE状態(app.js)へ統合される追加モジュール。
   AIは使用せず、既存のlocalStorage保存方式(state.goalKeeper)へ保存する。 */
(() => {
  "use strict";

  const App = window.QuestForgeApp;
  if (!App || !App.raw) {
    console.log("[v0] GoalKeeper: QuestForgeApp bridge not found");
    return;
  }
  const H = App.helpers;
  const $ = (sel) => document.querySelector(sel);
  const esc = H.escapeHtml;

  const DISPLAY_MODES = [
    { key: "reason", label: "理由モード" },
    { key: "future", label: "未来モード" },
    { key: "loss", label: "損失モード" },
    { key: "progress", label: "進展モード" },
    { key: "minAction", label: "最小行動モード" },
    { key: "pastSelf", label: "過去の自分モード" }
  ];

  let autoShown = false;
  const firedSlots = {};

  const state = () => App.raw();
  const gk = () => state().goalKeeper;
  const today = () => H.today();

  function primaryProject() {
    const s = state();
    return s.projects.find(p => p.gkPrimary) || H.activeProject() || s.projects[0] || null;
  }
  function hasGoalInfo(p) {
    return Boolean(p && (p.gkReason || p.gkFuture || p.gkLoss || p.gkMantra || p.gkFirstStep || p.gkPrimary));
  }
  function readLog(date) { return gk().logs[date] || {}; }
  function writeLog(date, patch) {
    const s = state();
    const l = s.goalKeeper.logs[date] || {};
    Object.assign(l, patch);
    s.goalKeeper.logs[date] = l;
  }
  function touchLastCheck() { state().goalKeeper.lastCheckAt = new Date().toISOString(); }

  function hasFocus(date) { return state().focusSessions.some(x => x.date === date); }
  function hasQuestDone(date) { return state().transactions.some(t => t.type === "quest" && t.date === date); }
  function isActioned(date) {
    const l = readLog(date);
    return Boolean(l.actionStarted || (Number(l.eveningMinutes) > 0) || hasFocus(date) || hasQuestDone(date));
  }
  function logHasActivity(date) {
    const l = readLog(date);
    return Boolean(l.briefViewed || l.todayStep || l.actionStarted || l.eveningDone) || hasFocus(date) || hasQuestDone(date);
  }

  function connection(date) {
    const l = readLog(date);
    let score = 0;
    const items = [
      { label: "目標ブリーフを確認", ok: Boolean(l.briefViewed) },
      { label: "達成理由を確認", ok: Boolean(l.reasonViewed) },
      { label: "今日の一歩を設定", ok: Boolean(l.todayStep) },
      { label: "行動を開始・時間を記録", ok: isActioned(date) },
      { label: "夜の振り返りを実施", ok: Boolean(l.eveningDone) }
    ];
    items.forEach(i => { if (i.ok) score += 20; });
    return { score, items };
  }

  function dayNumber(date = today()) {
    return Math.round(new Date(`${date}T12:00:00`).getTime() / 86400000);
  }
  function displayMode(date = today()) {
    return DISPLAY_MODES[((dayNumber(date) % DISPLAY_MODES.length) + DISPLAY_MODES.length) % DISPLAY_MODES.length];
  }
  function daysLeft(p) {
    if (!p?.deadline) return null;
    return H.daysBetween(today(), p.deadline);
  }
  function daysLeftLabel(p) {
    const d = daysLeft(p);
    if (d === null) return "期限なし";
    if (d < 0) return `期限超過（${Math.abs(d)}日）`;
    if (d === 0) return "本日が期限";
    return `あと ${d} 日`;
  }
  function projectProgress(p) {
    const qs = state().quests.filter(q => q.projectId === p.id && q.recurrence === "none");
    if (!qs.length) return 0;
    const done = qs.filter(q => q.completions && q.completions.length).length;
    return Math.round(done / qs.length * 100);
  }
  function modeHeadline(mode, p) {
    switch (mode.key) {
      case "reason": return p.gkReason ? `達成理由：${p.gkReason}` : "なぜこの目標を選んだのかを、もう一度思い出してください。";
      case "future": return p.gkFuture ? `得られる未来：${p.gkFuture}` : "達成した先にある景色を、具体的に思い描いてください。";
      case "loss": return p.gkLoss ? `失うもの：${p.gkLoss}` : "今日動かなければ、静かに遠ざかるものがあります。";
      case "progress": return `現在の進捗は ${projectProgress(p)}%。${daysLeftLabel(p)}。今日の一歩で前に進めます。`;
      case "minAction": return p.gkFirstStep ? `最小の一歩：${p.gkFirstStep}` : "完璧を目指さず、5分でできる最小の行動から始めましょう。";
      case "pastSelf": return "この目標を決めたときの自分は、今日のあなたに何を期待していますか？";
      default: return "";
    }
  }

  /* ---------- 朝のブリーフ ---------- */
  function openBrief() {
    const p = primaryProject();
    const body = $("#gk-brief-body");
    if (!p) {
      body.innerHTML = `<p class="gk-note">最重要目標が未設定です。プロジェクト編集から「目標保持情報」を入力し、最重要目標に設定してください。</p>`;
      $("#gk-brief-step").value = "";
      $("#gk-brief-dialog").showModal();
      return;
    }
    const mode = displayMode();
    const yLog = readLog(H.addDays(today(), -1));
    const tLog = readLog(today());
    const carriedStep = tLog.todayStep || yLog.tomorrowStep || "";
    $("#gk-brief-eyebrow").textContent = `MORNING BRIEF ・ ${mode.label}`;
    body.innerHTML = `
      <p class="gk-mode-headline">${esc(modeHeadline(mode, p))}</p>
      <div class="gk-brief-grid">
        <div><span class="gk-k">現在の最重要目標</span><strong>${esc(p.title)}</strong></div>
        <div><span class="gk-k">期限までの残り</span><strong>${esc(daysLeftLabel(p))}</strong></div>
        <div><span class="gk-k">達成理由</span><p>${esc(p.gkReason || "未設定")}</p></div>
        <div><span class="gk-k">毎日思い出したい言葉</span><p>${esc(p.gkMantra || "未設定")}</p></div>
        <div class="gk-brief-carry"><span class="gk-k">前日に設定した今日の一歩</span><p>${esc(yLog.tomorrowStep || "前日の設定はありません")}</p></div>
      </div>`;
    $("#gk-brief-step").value = carriedStep;
    // ブリーフ表示＝目標確認・理由確認とみなす
    writeLog(today(), { briefViewed: true, reasonViewed: true });
    touchLastCheck();
    App.commit();
    $("#gk-brief-dialog").showModal();
  }
  function submitBrief(event) {
    event.preventDefault();
    const step = $("#gk-brief-step").value.trim();
    if (step) writeLog(today(), { todayStep: step });
    touchLastCheck();
    $("#gk-brief-dialog").close();
    App.commit();
    App.showToast(step ? "今日の一歩を保存しました。" : "ブリーフを確認しました。", "success");
  }

  /* ---------- 夜の振り返り ---------- */
  function openEvening() {
    const p = primaryProject();
    const l = readLog(today());
    $("#gk-evening-context").innerHTML = p
      ? `目標：<strong>${esc(p.title)}</strong>　今日の一歩：${esc(l.todayStep || "未設定")}`
      : "最重要目標が未設定です。";
    $("#gk-eve-did").value = l.eveningDid || "";
    $("#gk-eve-minutes").value = l.eveningMinutes || 0;
    $("#gk-eve-stepdone").checked = Boolean(l.stepDone);
    $("#gk-eve-tomorrow").value = l.tomorrowStep || "";
    $("#gk-eve-insight").value = l.insight || "";
    $("#gk-evening-dialog").showModal();
  }
  function submitEvening(event) {
    event.preventDefault();
    const minutes = Math.max(0, Number($("#gk-eve-minutes").value) || 0);
    writeLog(today(), {
      eveningDid: $("#gk-eve-did").value.trim(),
      eveningMinutes: minutes,
      stepDone: $("#gk-eve-stepdone").checked,
      tomorrowStep: $("#gk-eve-tomorrow").value.trim(),
      insight: $("#gk-eve-insight").value.trim(),
      eveningDone: true,
      actionStarted: minutes > 0 ? true : readLog(today()).actionStarted
    });
    touchLastCheck();
    $("#gk-evening-dialog").close();
    App.commit();
    App.showToast("夜の振り返りを保存しました。", "success");
  }

  /* ---------- 行動開始 ---------- */
  function startAction() {
    writeLog(today(), { actionStarted: true });
    touchLastCheck();
    App.commit();
    App.showToast("行動の開始を記録しました。", "success");
  }

  /* ---------- 3日間未確認 → 復帰支援 ---------- */
  function lastActivityDate() {
    const dates = Object.keys(gk().logs).filter(d => logHasActivity(d));
    state().focusSessions.forEach(s => dates.push(s.date));
    state().transactions.filter(t => t.type === "quest").forEach(t => dates.push(t.date));
    if (!dates.length) return null;
    return dates.sort().at(-1);
  }
  function needsRecovery() {
    const p = primaryProject();
    if (!p || p.status === "paused") return false;
    const last = lastActivityDate();
    const anchor = last || p.createdAt || today();
    return H.daysBetween(anchor, today()) >= 3;
  }
  function openRecovery() { $("#gk-recovery-dialog").showModal(); }
  function handleRecoveryChoice(choice) {
    const p = primaryProject();
    writeLog(today(), { recovery: choice });
    touchLastCheck();
    $("#gk-recovery-dialog").close();
    if (choice === "resume5") {
      writeLog(today(), { todayStep: "5分だけ再開する（5分の行動）", actionStarted: true, briefViewed: true });
      App.commit();
      App.showToast("5分の行動を今日の一歩に登録しました。", "success");
      App.navigate("goalkeeper");
      return;
    }
    if (choice === "pause" && p) {
      p.status = "paused";
      App.commit();
      App.showToast("目標を一時停止しました。落ち着いたら再開できます。", "success");
      return;
    }
    App.commit();
    if (choice === "smaller") { App.showToast("次の行動を、半分の大きさに設定し直しましょう。"); App.navigate("goalkeeper"); }
    else if (choice === "deadline") { App.showToast("期限を現実的な日付へ見直しましょう。"); App.navigate("projects"); }
    else if (choice === "review") { App.showToast("目標そのものを、今の自分に合う形へ見直しましょう。"); App.navigate("projects"); }
  }

  /* ---------- 通知 ---------- */
  function notificationsSupported() { return "Notification" in window; }
  function pushStatusText() {
    if (!notificationsSupported()) return "このブラウザは通知に非対応です";
    if (Notification.permission === "granted") return "許可済み";
    if (Notification.permission === "denied") return "ブロック中（ブラウザ設定から許可してください）";
    return "未許可";
  }
  async function enableNotifications() {
    if (!notificationsSupported()) { App.showToast("このブラウザは通知に対応していません。", "error"); renderView(); return; }
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        state().goalKeeper.notifications.enabled = true;
        App.commit();
        App.showToast("通知を有効化しました。", "success");
      } else {
        App.showToast("通知が許可されませんでした。ブラウザ設定から変更できます。", "error");
      }
    } catch {
      App.showToast("通知を有効化できませんでした。", "error");
    }
    renderView();
  }
  function saveNotificationSettings() {
    const n = state().goalKeeper.notifications;
    n.morning.on = $("#gk-nt-morning-on").checked;
    n.morning.time = $("#gk-nt-morning-time").value || "08:00";
    n.noon.on = $("#gk-nt-noon-on").checked;
    n.noon.time = $("#gk-nt-noon-time").value || "12:00";
    n.evening.on = $("#gk-nt-evening-on").checked;
    n.evening.time = $("#gk-nt-evening-time").value || "20:00";
    App.commit();
    App.showToast("通知設定を保存しました。", "success");
  }
  function fireNotification(slot) {
    if (!notificationsSupported() || Notification.permission !== "granted") return;
    const p = primaryProject();
    const d = daysLeft(p);
    const messages = {
      morning: `期限まであと${d === null ? "―" : Math.max(0, d)}日です。今日、この目標を1ミリ進める行動は何ですか？`,
      noon: "今日の一歩は進んでいますか？5分だけでも開始すると、目標との接続が戻ります。",
      evening: "今日、目標のために何をしましたか？小さな進展も記録してください。"
    };
    try { new Notification("QUEST FORGE ・ 目標保持", { body: messages[slot], tag: `gk-${slot}` }); } catch { /* ignore */ }
  }
  function checkNotifications() {
    const n = gk().notifications;
    if (!n.enabled || !notificationsSupported() || Notification.permission !== "granted") return;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    ["morning", "noon", "evening"].forEach(slot => {
      const cfg = n[slot];
      if (cfg?.on && cfg.time === hhmm) {
        const key = `${today()}:${slot}`;
        if (!firedSlots[key]) { firedSlots[key] = true; fireNotification(slot); }
      }
    });
  }

  /* ---------- レンダリング ---------- */
  function renderDashboard() {
    const host = $("#gk-dashboard-body");
    if (!host) return;
    const p = primaryProject();
    const mode = displayMode();
    $("#gk-dash-mode").textContent = mode.label;
    if (!p) {
      host.innerHTML = `<div class="empty-state"><strong>目標保持は未設定です</strong>プロジェクトを作成し、目標保持情報を入力してください。</div>`;
      return;
    }
    const conn = connection(today());
    const l = readLog(today());
    host.innerHTML = `
      <div class="gk-conn-row">
        <div class="gk-conn-gauge">
          <div class="gk-conn-top"><span>今日の目標接続度</span><strong>${conn.score}%</strong></div>
          <div class="progress-track"><div class="progress-fill" style="width:${conn.score}%"></div></div>
        </div>
      </div>
      <div class="gk-dash-facts">
        <div><span class="gk-k">今日の一歩</span><strong>${esc(l.todayStep || "未設定")}</strong></div>
        <div><span class="gk-k">最終確認</span><strong>${gk().lastCheckAt ? esc(H.formatDateTime(gk().lastCheckAt)) : "記録なし"}</strong></div>
      </div>
      <div class="button-row gk-dash-actions">
        <button class="primary small" data-gk="open-brief">朝のブリーフを開く</button>
        <button class="secondary small" data-gk="open-evening">夜の振り返りを開く</button>
        <button class="secondary small" data-gk="start-action">行動を開始</button>
        <button class="ghost small" data-gk="open-view">目標保持を開く</button>
      </div>`;
  }

  function renderView() {
    const host = $("#gk-view");
    if (!host) return;
    const p = primaryProject();
    if (!p) {
      host.innerHTML = `<div class="empty-state"><strong>最重要目標が未設定です</strong>「プロジェクト」から目標を作成し、編集画面の「目標保持情報」で最重要目標に設定してください。</div>`;
      return;
    }
    const conn = connection(today());
    const l = readLog(today());
    const mode = displayMode();
    const n = gk().notifications;
    const recent = Object.keys(gk().logs).sort().reverse().slice(0, 7);

    host.innerHTML = `
      <div class="two-column">
        <article class="panel gk-goal-panel">
          <div class="panel-heading"><div><span class="eyebrow">PRIMARY GOAL ・ ${esc(mode.label)}</span><h3>${esc(p.title)}</h3></div><span class="badge">${esc(daysLeftLabel(p))}</span></div>
          <p class="gk-mode-headline">${esc(modeHeadline(mode, p))}</p>
          <dl class="gk-goal-dl">
            <div><dt>達成理由</dt><dd>${esc(p.gkReason || "未設定")}</dd></div>
            <div><dt>達成後に得られる未来</dt><dd>${esc(p.gkFuture || "未設定")}</dd></div>
            <div><dt>達成できなかった場合に失うもの</dt><dd>${esc(p.gkLoss || "未設定")}</dd></div>
            <div><dt>毎日思い出したい言葉</dt><dd>${esc(p.gkMantra || "未設定")}</dd></div>
            <div><dt>最初の一歩</dt><dd>${esc(p.gkFirstStep || "未設定")}</dd></div>
          </dl>
        </article>
        <article class="panel gk-conn-panel">
          <div class="panel-heading"><div><span class="eyebrow">CONNECTION</span><h3>今日の目標接続度</h3></div><strong class="gk-conn-big">${conn.score}%</strong></div>
          <div class="progress-track"><div class="progress-fill" style="width:${conn.score}%"></div></div>
          <ul class="gk-conn-list">
            ${conn.items.map(i => `<li class="${i.ok ? "on" : ""}"><span>${i.ok ? "◆" : "◇"}</span>${esc(i.label)}<em>+20</em></li>`).join("")}
          </ul>
          <p class="subtle">タスクを完了できなかった日でも、目標確認や次の行動設定で接続度は上がります。</p>
        </article>
      </div>

      <div class="two-column">
        <article class="panel">
          <div class="panel-heading"><div><span class="eyebrow">TODAY</span><h3>今日の一歩</h3></div></div>
          <p class="gk-today-step">${esc(l.todayStep || "まだ設定されていません")}</p>
          <div class="button-row">
            <button class="primary small" data-gk="open-brief">朝のブリーフ</button>
            <button class="secondary small" data-gk="open-evening">夜の振り返り</button>
            <button class="secondary small" data-gk="start-action">行動を開始</button>
          </div>
        </article>
        <article class="panel">
          <div class="panel-heading"><div><span class="eyebrow">HISTORY</span><h3>日ごとの記録</h3></div></div>
          <div class="history-list">
            ${recent.length ? recent.map(d => {
              const rl = gk().logs[d];
              const c = connection(d).score;
              return `<div class="history-row"><div><strong>${esc(H.formatDate(d, { month: "short", day: "numeric", weekday: "short" }))}</strong><small>一歩：${esc(rl.todayStep || "―")}${rl.eveningDone ? " ・振り返り済" : ""}</small></div><strong>${c}%</strong></div>`;
            }).join("") : `<div class="empty-state">記録はまだありません。</div>`}
          </div>
        </article>
      </div>

      <article class="panel gk-notify-panel">
        <div class="panel-heading"><div><span class="eyebrow">NOTIFICATIONS</span><h3>ブラウザ通知</h3></div><span class="badge">状態：${esc(pushStatusText())}</span></div>
        ${notificationsSupported()
          ? `<p class="subtle">許可すると、朝・昼・夜に目標へ戻すための通知を送れます（このアプリを開いている間に指定時刻で通知します）。</p>`
          : `<p class="notice">このブラウザは通知に非対応のため、通知は送信されません。設定の保存のみ可能です。</p>`}
        <div class="gk-notify-grid">
          <div class="gk-notify-slot"><label class="check-label"><input type="checkbox" id="gk-nt-morning-on" ${n.morning.on ? "checked" : ""}/> 朝</label><input type="time" id="gk-nt-morning-time" value="${esc(n.morning.time)}"/></div>
          <div class="gk-notify-slot"><label class="check-label"><input type="checkbox" id="gk-nt-noon-on" ${n.noon.on ? "checked" : ""}/> 昼</label><input type="time" id="gk-nt-noon-time" value="${esc(n.noon.time)}"/></div>
          <div class="gk-notify-slot"><label class="check-label"><input type="checkbox" id="gk-nt-evening-on" ${n.evening.on ? "checked" : ""}/> 夜</label><input type="time" id="gk-nt-evening-time" value="${esc(n.evening.time)}"/></div>
        </div>
        <div class="button-row">
          <button class="primary small" data-gk="save-notify">通知設定を保存</button>
          <button class="secondary small" data-gk="enable-notify" ${notificationsSupported() ? "" : "disabled"}>通知を許可</button>
          <button class="ghost small" data-gk="recovery">復帰支援を開く</button>
        </div>
      </article>`;
  }

  function renderAll() { renderDashboard(); renderView(); }

  /* ---------- イベント ---------- */
  function bind() {
    document.addEventListener("click", (event) => {
      const target = event.target.closest("[data-gk]");
      if (!target) return;
      const action = target.dataset.gk;
      if (action === "open-brief") openBrief();
      else if (action === "open-evening") openEvening();
      else if (action === "start-action") startAction();
      else if (action === "open-view") App.navigate("goalkeeper");
      else if (action === "save-notify") saveNotificationSettings();
      else if (action === "enable-notify") enableNotifications();
      else if (action === "recovery") openRecovery();
      else if (action === "recovery-choice") handleRecoveryChoice(target.dataset.choice);
    });
    $("#gk-brief-form")?.addEventListener("submit", submitBrief);
    $("#gk-evening-form")?.addEventListener("submit", submitEvening);
    document.addEventListener("questforge:render", renderAll);
  }

  function autoOpen() {
    if (autoShown) return;
    autoShown = true;
    const p = primaryProject();
    if (!p) return;
    if (needsRecovery()) { openRecovery(); return; }
    if (!readLog(today()).briefViewed) openBrief();
  }

  function init() {
    bind();
    renderAll();
    autoOpen();
    setInterval(checkNotifications, 30000);
    checkNotifications();
  }

  init();
})();
