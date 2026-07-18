(() => {
  "use strict";

  const STORAGE_KEY = "quest-forge-v3";
  const V2_KEY = "quest-forge-v2";
  const LEGACY_KEY = "quest-forge-mvp-v1";
  const AI_TOKEN_KEY = "quest-forge-ai-token";
  const XP_BY_DIFFICULTY = { E: 5, D: 10, C: 25, B: 50, A: 100, S: 300 };
  const CATEGORY_LABELS = {
    planning: "企画力", writing: "文章力", focus: "集中力", business: "事業力",
    health: "健康管理", emotion: "感情管理", recovery: "復帰力"
  };
  const CATEGORY_ICONS = {
    planning: "🧭", writing: "✍️", focus: "🎯", business: "🏪",
    health: "💪", emotion: "🫀", recovery: "🌱"
  };
  const THEME_TERMS = {
    rpg: { story: "冒険", quest: "クエスト", boss: "メインボス", icon: "⚔️" },
    business: { story: "事業成長", quest: "プロジェクト", boss: "最大ボトルネック", icon: "📈" },
    space: { story: "宇宙開拓", quest: "ミッション", boss: "航行障害", icon: "🚀" }
  };
  const SKILL_NODES = {
    planning: [[0,"地図を描く"],[50,"優先順位"],[150,"逆算設計"],[300,"資源配分"],[600,"戦略家"]],
    writing: [[0,"一文を作る"],[50,"構成の型"],[150,"伝わる表現"],[300,"編集眼"],[600,"言葉の錬金術"]],
    focus: [[0,"着手"],[50,"通知遮断"],[150,"深い集中"],[300,"フロー誘導"],[600,"没頭の騎士"]],
    business: [[0,"価値を定義"],[50,"検証"],[150,"導線設計"],[300,"改善循環"],[600,"事業の開拓者"]],
    health: [[0,"体調記録"],[50,"小さな運動"],[150,"回復設計"],[300,"継続体力"],[600,"生命力の守護者"]],
    emotion: [[0,"感情認識"],[50,"一呼吸"],[150,"再解釈"],[300,"感情調整"],[600,"心の調律師"]],
    recovery: [[0,"戻る"],[50,"原因把握"],[150,"再開の型"],[300,"失敗耐性"],[600,"不屈の帰還者"]]
  };
  const DEFAULT_REWARDS = [
    { id: "coffee", icon: "☕", title: "好きな飲み物", description: "作業後に、好きな飲み物を楽しむ。", cost: 100, builtIn: true },
    { id: "reading", icon: "📚", title: "読書・漫画30分", description: "罪悪感なく、読みたいものを楽しむ。", cost: 180, builtIn: true },
    { id: "cafe", icon: "🏕️", title: "カフェ作業権", description: "好きな場所へ移動して環境を変える。", cost: 250, builtIn: true },
    { id: "movie", icon: "🎬", title: "映画・アニメ1本", description: "一区切りついた日の大型報酬。", cost: 350, builtIn: true },
    { id: "free", icon: "🕊️", title: "自由時間60分", description: "予定を空け、自分のために使う。", cost: 400, builtIn: true },
    { id: "book", icon: "📖", title: "欲しい本を1冊", description: "長期目標を進めた自分への投資報酬。", cost: 500, builtIn: true }
  ];

  const defaultState = () => ({
    version: 3,
    projects: [],
    quests: [],
    activeProjectId: null,
    transactions: [],
    rewards: structuredClone(DEFAULT_REWARDS),
    purchases: [],
    focusSessions: [],
    dailyPlans: {},
    aiReviews: {},
    settings: { timerMinutes: 25, chestRate: 25, aiMode: "endpoint", aiEndpoint: "/api/ai", theme: "rpg" },
    timer: { seconds: 1500, questId: null },
    goalKeeper: {
      logs: {},
      lastCheckAt: null,
      notifications: {
        enabled: false,
        morning: { on: true, time: "08:00" },
        noon: { on: true, time: "12:00" },
        evening: { on: true, time: "20:00" }
      }
    },
    createdAt: new Date().toISOString()
  });

  const GOAL_KEEPER_PROJECT_DEFAULTS = { gkReason: "", gkFuture: "", gkLoss: "", gkMantra: "", gkFirstStep: "", gkPrimary: false };
  function normalizeGoalKeeper(raw) {
    const base = defaultState().goalKeeper;
    if (!raw || typeof raw !== "object") return base;
    const notif = raw.notifications && typeof raw.notifications === "object" ? raw.notifications : {};
    return {
      logs: raw.logs && typeof raw.logs === "object" ? raw.logs : {},
      lastCheckAt: raw.lastCheckAt || null,
      notifications: {
        enabled: Boolean(notif.enabled),
        morning: { on: notif.morning?.on !== false, time: notif.morning?.time || "08:00" },
        noon: { on: notif.noon?.on !== false, time: notif.noon?.time || "12:00" },
        evening: { on: notif.evening?.on !== false, time: notif.evening?.time || "20:00" }
      }
    };
  }

  let state = loadState();
  let currentQuestFilter = "active";
  let timerInterval = null;
  let deferredInstallPrompt = null;

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const escapeHtml = (value = "") => String(value)
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#039;");

  function dateKey(date = new Date()) {
    const d = date instanceof Date ? date : new Date(`${date}T00:00:00`);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
  const today = () => dateKey(new Date());
  function addDays(dateString, days) {
    const d = new Date(`${dateString}T12:00:00`);
    d.setDate(d.getDate() + days);
    return dateKey(d);
  }
  function daysBetween(start, end) {
    const a = new Date(`${start}T12:00:00`);
    const b = new Date(`${end}T12:00:00`);
    return Math.round((b - a) / 86400000);
  }
  function formatDate(value, options = { month: "short", day: "numeric" }) {
    if (!value) return "期限なし";
    return new Intl.DateTimeFormat("ja-JP", options).format(new Date(`${value}T12:00:00`));
  }
  function formatDateTime(value) {
    if (!value) return "";
    return new Intl.DateTimeFormat("ja-JP", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
  }
  function weekdayIndex(value = today()) { return new Date(`${value}T12:00:00`).getDay(); }
  function startOfWeek(value = today()) {
    const d = new Date(`${value}T12:00:00`);
    const diff = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - diff);
    return dateKey(d);
  }


  function sessionGet(key) { try { return sessionStorage.getItem(key) || ""; } catch { return ""; } }
  function sessionSet(key, value) { try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); } catch { /* preview environment */ } }

  function normalizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== "object") return base;
    return {
      ...base,
      ...raw,
      projects: Array.isArray(raw.projects) ? raw.projects.map(p => ({ ...GOAL_KEEPER_PROJECT_DEFAULTS, ...p })) : [],
      quests: Array.isArray(raw.quests) ? raw.quests.map(q => ({ completions: [], recurrence: "none", weeklyDay: 1, priority: 2, estimatedMinutes: 25, parentId: null, notes: "", order: 0, ...q })) : [],
      transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
      rewards: Array.isArray(raw.rewards) && raw.rewards.length ? raw.rewards : structuredClone(DEFAULT_REWARDS),
      purchases: Array.isArray(raw.purchases) ? raw.purchases : [],
      focusSessions: Array.isArray(raw.focusSessions) ? raw.focusSessions : [],
      dailyPlans: raw.dailyPlans && typeof raw.dailyPlans === "object" ? raw.dailyPlans : {},
      aiReviews: raw.aiReviews && typeof raw.aiReviews === "object" ? raw.aiReviews : {},
      settings: { ...base.settings, ...(raw.settings || {}) },
      timer: { ...base.timer, ...(raw.timer || {}) },
      goalKeeper: normalizeGoalKeeper(raw.goalKeeper)
    };
  }

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(V2_KEY));
      return normalizeState(saved);
    } catch {
      return defaultState();
    }
  }
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* 保存不可でも動作を継続 */ }
    window.QuestForgeCloud?.queueSave?.(structuredClone(state));
  }

  function migrateLegacy(silent = false) {
    let legacy;
    try { legacy = JSON.parse(localStorage.getItem(LEGACY_KEY)); } catch { legacy = null; }
    if (!legacy?.goal) {
      if (!silent) showToast("移行できる旧版データが見つかりません。", "error");
      return false;
    }
    const projectId = uid();
    const project = {
      id: projectId, title: legacy.goal.title || "旧版から移行した目標",
      description: legacy.goal.description || "", deadline: legacy.goal.deadline || addDays(today(), 30),
      theme: legacy.goal.theme || "rpg", status: "active", createdAt: legacy.goal.createdAt || today()
    };
    state.projects.push(project);
    const migratedQuests = (legacy.quests || []).map((q, index) => ({
      id: uid(), projectId, parentId: null, title: q.title || `クエスト${index + 1}`, notes: "",
      category: q.category || "planning", difficulty: q.difficulty || "C", xp: Number(q.xp) || 25,
      priority: 2, estimatedMinutes: 25, due: q.due || project.deadline, recurrence: "none", weeklyDay: 1,
      completions: q.completed ? [q.completedAt ? dateKey(new Date(q.completedAt)) : today()] : [],
      isRecovery: Boolean(q.isRecovery), source: "legacy", order: index, createdAt: new Date().toISOString()
    }));
    state.quests.push(...migratedQuests);
    migratedQuests.forEach(q => {
      if (!q.completions.length) return;
      const completionDate = q.completions[0];
      state.transactions.push({
        id: uid(), type: "quest", xpDelta: q.xp, goldDelta: Math.ceil(q.xp / 2), shieldDelta: 0,
        questId: q.id, completionKey: `${q.id}:${completionDate}`, date: completionDate,
        createdAt: q.completedAt || new Date().toISOString(), note: `旧版：${q.title}`
      });
    });
    state.activeProjectId = projectId;
    saveState();
    if (!silent) showToast("旧版データを第2版へ移行しました。", "success");
    return true;
  }

  function totals() {
    return state.transactions.reduce((acc, t) => {
      acc.xp += Number(t.xpDelta) || 0;
      acc.gold += Number(t.goldDelta) || 0;
      acc.shields += Number(t.shieldDelta) || 0;
      return acc;
    }, { xp: 0, gold: 0, shields: 0 });
  }
  function getLevel(xp = totals().xp) { return Math.max(1, Math.floor(xp / 100) + 1); }
  function playerTitle(level) {
    if (level >= 30) return "自己実現の開拓者";
    if (level >= 20) return "戦略の指揮官";
    if (level >= 10) return "集中の騎士";
    if (level >= 5) return "習慣の探索者";
    return "見習い冒険者";
  }
  const activeProject = () => state.projects.find(p => p.id === state.activeProjectId) || state.projects.find(p => p.status === "active") || state.projects[0] || null;
  const getProject = id => state.projects.find(p => p.id === id);
  const getQuest = id => state.quests.find(q => q.id === id);
  function projectQuests(projectId) { return state.quests.filter(q => q.projectId === projectId); }
  function isOneOffComplete(q) { return q.recurrence === "none" && q.completions.length > 0; }
  function isCompletedOn(q, date = today()) { return q.completions.includes(date); }
  function isDueOn(q, date = today()) {
    if (q.recurrence === "daily") return true;
    if (q.recurrence === "weekdays") return weekdayIndex(date) >= 1 && weekdayIndex(date) <= 5;
    if (q.recurrence === "weekly") return weekdayIndex(date) === Number(q.weeklyDay);
    return !isOneOffComplete(q) && (!q.due || q.due <= date);
  }
  function recurrenceLabel(q) {
    if (q.recurrence === "daily") return "毎日";
    if (q.recurrence === "weekdays") return "平日";
    if (q.recurrence === "weekly") return `毎週${["日","月","火","水","木","金","土"][Number(q.weeklyDay)]}曜`;
    return "単発";
  }

  function getProjectStats(project) {
    if (!project) return { totalXp: 0, completedXp: 0, actual: 0, scheduled: 0, gap: 0, remaining: 0, completed: 0, total: 0 };
    const relevant = projectQuests(project.id).filter(q => q.recurrence === "none" && !q.isRecovery);
    const totalXp = relevant.reduce((s, q) => s + q.xp, 0);
    const completedXp = relevant.filter(isOneOffComplete).reduce((s, q) => s + q.xp, 0);
    const actual = totalXp ? Math.round(completedXp / totalXp * 100) : 0;
    const totalDays = Math.max(1, daysBetween(project.createdAt || today(), project.deadline));
    const elapsed = Math.max(0, daysBetween(project.createdAt || today(), today()));
    const scheduled = clamp(Math.round(elapsed / totalDays * 100), 0, 100);
    return { totalXp, completedXp, actual, scheduled, gap: actual - scheduled, remaining: Math.max(0, totalXp - completedXp), completed: relevant.filter(isOneOffComplete).length, total: relevant.length };
  }

  function transactionDates(type = "quest") {
    return new Set(state.transactions.filter(t => t.type === type).map(t => t.date).filter(Boolean));
  }
  function protectedDates() {
    const dates = [];
    state.transactions.filter(t => t.type === "shield_use").forEach(t => (t.meta?.protectedDates || []).forEach(d => dates.push(d)));
    return new Set(dates);
  }
  function getStreak() {
    const active = transactionDates("quest");
    protectedDates().forEach(d => active.add(d));
    let cursor = today();
    if (!active.has(cursor)) cursor = addDays(cursor, -1);
    let count = 0;
    while (active.has(cursor)) { count += 1; cursor = addDays(cursor, -1); }
    return count;
  }
  function ensureStreakProtection(completionDate) {
    const activity = [...transactionDates("quest")].filter(d => d < completionDate).sort();
    if (!activity.length) return;
    const last = activity.at(-1);
    const missing = [];
    for (let d = addDays(last, 1); d < completionDate; d = addDays(d, 1)) missing.push(d);
    const already = protectedDates();
    const unprotected = missing.filter(d => !already.has(d));
    if (!unprotected.length) return;
    const available = totals().shields;
    if (available < unprotected.length) return;
    state.transactions.push({
      id: uid(), type: "shield_use", xpDelta: 0, goldDelta: 0, shieldDelta: -unprotected.length,
      date: completionDate, createdAt: new Date().toISOString(), note: `ストリークを${unprotected.length}日保護`, meta: { protectedDates: unprotected }
    });
    showToast(`シールド${unprotected.length}枚で連続記録を保護しました。`, "success");
  }

  function buildQuestTemplates(project) {
    const title = project.title.toLowerCase();
    const content = /セミナー|コンテンツ|記事|本|教材|動画|投稿|講座|スライド/.test(title);
    const business = /販売|事業|商品|売上|集客|導線|サービス|顧客|決済/.test(title);
    const study = /勉強|学習|資格|英語|プログラミング|習得|試験/.test(title);
    const health = /ダイエット|運動|筋トレ|健康|体重|睡眠/.test(title);
    let items;
    if (content || business) items = [
      ["完了条件と対象者を1文で定義する","planning","D",3,20],
      ["現状の資料と課題を一覧化する","planning","C",3,35],
      ["全体構成とマイルストーンを決める","planning","B",3,60],
      ["最重要パートの初稿を作る","writing","B",3,60],
      ["必要な素材・文章・画面を制作する","writing","A",2,120],
      ["矛盾・不足・離脱点を確認する","focus","C",2,40],
      ["小さなテストを1回実行する","business","B",3,60],
      ["結果を反映して完成版にする","business","A",3,120]
    ];
    else if (study) items = [
      ["習得後にできることを3つ定義する","planning","D",3,15],
      ["教材と学習範囲を決める","planning","C",2,30],
      ["基礎チュートリアルを1つ終える","focus","C",2,40],
      ["15分のスニペット学習を3回行う","focus","C",2,45],
      ["小さな実践課題を完成させる","planning","B",3,60],
      ["理解できない点を説明可能にする","writing","C",2,40],
      ["模擬テストまたは作品制作を行う","focus","A",3,120],
      ["弱点を復習し最終成果を完成する","planning","A",3,120]
    ];
    else if (health) items = [
      ["現在値と達成基準を記録する","health","D",3,15],
      ["1週間の行動ルールを3つ決める","planning","C",3,25],
      ["最小5分の運動メニューを作る","health","D",2,15],
      ["運動を3回実行する","health","C",2,45],
      ["食事・睡眠・体調を7日記録する","health","B",2,30],
      ["続かなかった原因を1つ修正する","emotion","C",3,25],
      ["中間測定を行い計画を調整する","health","B",3,30],
      ["最終測定と継続計画を作る","health","A",3,45]
    ];
    else items = [
      ["目標の完了条件を明確にする","planning","D",3,15],
      ["現在地と障害を書き出す","planning","C",3,30],
      ["中間地点を3つ作る","planning","C",3,30],
      ["最初の15分行動を実行する","focus","D",3,15],
      ["最重要成果物の初稿を作る","focus","B",3,60],
      ["進捗を確認し計画を修正する","planning","C",2,30],
      ["実践テストを行う","business","B",3,60],
      ["最終確認をして目標を完了する","business","A",3,90]
    ];
    const span = Math.max(1, daysBetween(today(), project.deadline));
    return items.map((item, i) => ({
      id: uid(), projectId: project.id, parentId: null, title: item[0], notes: "",
      category: item[1], difficulty: item[2], xp: XP_BY_DIFFICULTY[item[2]], priority: item[3], estimatedMinutes: item[4],
      due: addDays(today(), Math.max(0, Math.round((i + 1) / items.length * span))), recurrence: "none", weeklyDay: 1,
      completions: [], isRecovery: false, source: "builtin", order: i, createdAt: new Date().toISOString()
    }));
  }

  async function callAiEndpoint(action, payload) {
    const endpoint = state.settings.aiEndpoint?.trim() || "/api/ai";
    if (state.settings.aiMode !== "endpoint") throw new Error("AIモードが有効ではありません。");
    const token = await window.QuestForgeCloud?.getAccessToken?.() || sessionGet(AI_TOKEN_KEY);
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action, ...payload })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `接続エラー：${response.status}`);
    return data;
  }

  async function generateQuestsForProject(project) {
    if (state.settings.aiMode !== "endpoint") return buildQuestTemplates(project);
    try {
      showToast("AIでクエストを分解しています…");
      const data = await callAiEndpoint("decompose_goal", { goal: { title: project.title, description: project.description, deadline: project.deadline, theme: project.theme } });
      if (!Array.isArray(data.quests) || !data.quests.length) throw new Error("quests配列がありません。");
      return data.quests.slice(0, 20).map((q, i) => {
        const difficulty = XP_BY_DIFFICULTY[q.difficulty] ? q.difficulty : "C";
        return {
          id: uid(), projectId: project.id, parentId: null, title: String(q.title || `クエスト${i + 1}`).slice(0,120), notes: String(q.notes || "").slice(0,600),
          category: CATEGORY_LABELS[q.category] ? q.category : "planning", difficulty, xp: XP_BY_DIFFICULTY[difficulty],
          priority: clamp(Number(q.priority) || 2, 1, 3), estimatedMinutes: clamp(Number(q.estimatedMinutes) || 25, 5, 480),
          due: q.due || project.deadline, recurrence: "none", weeklyDay: 1, completions: [], isRecovery: false,
          source: "ai", order: i, createdAt: new Date().toISOString()
        };
      });
    } catch (error) {
      showToast(`AI分解に失敗したため内蔵方式を使用：${error.message}`, "error");
      return buildQuestTemplates(project);
    }
  }

  function addTransaction(data) {
    state.transactions.push({ id: uid(), xpDelta: 0, goldDelta: 0, shieldDelta: 0, createdAt: new Date().toISOString(), ...data });
  }
  function rollChest(source = "quest", completionKey = null, force = false) {
    const rate = clamp(Number(state.settings.chestRate) || 0, 0, 100) / 100;
    if (!force && Math.random() >= rate) return null;
    const r = Math.random();
    let rarity = r < .70 ? "通常" : r < .92 ? "銀" : r < .99 ? "金" : "伝説";
    let reward;
    if (rarity === "通常") reward = Math.random() < .5 ? { xp: 10, gold: 0, shield: 0, text: "ボーナス10XP" } : { xp: 0, gold: 15, shield: 0, text: "15ゴールド" };
    else if (rarity === "銀") reward = Math.random() < .5 ? { xp: 0, gold: 35, shield: 0, text: "35ゴールド" } : { xp: 0, gold: 0, shield: 1, text: "ストリークシールド1枚" };
    else if (rarity === "金") reward = Math.random() < .5 ? { xp: 60, gold: 0, shield: 0, text: "ボーナス60XP" } : { xp: 0, gold: 80, shield: 0, text: "80ゴールド" };
    else reward = { xp: 150, gold: 150, shield: 1, text: "150XP・150ゴールド・シールド1枚" };
    addTransaction({
      type: source === "daily" ? "chest_daily" : "chest", xpDelta: reward.xp, goldDelta: reward.gold, shieldDelta: reward.shield,
      date: today(), completionKey, note: `${rarity}の宝箱：${reward.text}`, meta: { rarity, source }
    });
    showMessage(`${rarity}の宝箱`, `${reward.text}を獲得しました。`);
    return reward;
  }

  function toggleQuest(questId) {
    const q = getQuest(questId);
    if (!q) return;
    const completionDate = q.recurrence === "none" ? (q.completions[0] || today()) : today();
    const completed = q.recurrence === "none" ? isOneOffComplete(q) : isCompletedOn(q, completionDate);
    const completionKey = `${q.id}:${completionDate}`;
    if (completed) {
      q.completions = q.completions.filter(d => d !== completionDate);
      state.transactions = state.transactions.filter(t => t.completionKey !== completionKey);
      showToast("完了を取り消し、XP・報酬を再計算しました。");
    } else {
      if (q.recurrence === "none") q.completions = [today()];
      else q.completions.push(completionDate);
      addTransaction({ type: "quest", xpDelta: q.xp, goldDelta: Math.ceil(q.xp / 2), shieldDelta: 0, questId: q.id, completionKey, date: completionDate, note: `クエストクリア：${q.title}` });
      ensureStreakProtection(completionDate);
      showToast(`クエストクリア！ ＋${q.xp}XP`, "success");
      rollChest("quest", completionKey, false);
    }
    render();
  }

  function createRecoveryQuest(projectId = activeProject()?.id) {
    if (!projectId) return showToast("先にプロジェクトを作成してください。", "error");
    const candidates = [
      ["5分だけ最重要タスクに触れる","focus",5], ["止まった原因を1つ書き出す","emotion",10],
      ["明日の最初の一手を1つ決める","planning",10], ["作業場所を3分だけ整える","recovery",5],
      ["未完了タスクを1つ、半分のサイズへ分割する","recovery",10]
    ];
    const item = candidates[Math.floor(Math.random() * candidates.length)];
    state.quests.unshift({
      id: uid(), projectId, parentId: null, title: item[0], notes: "再開すること自体が目的のクエストです。", category: item[1], difficulty: "D", xp: 10,
      priority: 3, estimatedMinutes: item[2], due: today(), recurrence: "none", weeklyDay: 1, completions: [], isRecovery: true, source: "recovery", order: -1, createdAt: new Date().toISOString()
    });
    showToast("リカバリークエストを生成しました。", "success");
    render(); navigate("quests");
  }

  function scoreQuest(q, energy, focus) {
    const dueDistance = q.due ? daysBetween(today(), q.due) : 30;
    const urgency = dueDistance < 0 ? 30 : dueDistance === 0 ? 24 : Math.max(0, 14 - dueDistance);
    const priority = Number(q.priority) * 16;
    const impact = q.xp / 4;
    const energyFit = energy <= 2 ? Math.max(0, 30 - q.estimatedMinutes / 2) : energy >= 4 ? q.xp / 5 : 10;
    const weights = {
      impact: impact * 2 + priority + urgency,
      deadline: urgency * 2 + priority + impact,
      "easy-start": energyFit * 2 + priority + urgency / 2,
      balance: priority + urgency + impact + energyFit
    };
    return weights[focus] || weights.balance;
  }
  function eligibleForPlan(q, projectId) {
    if (projectId !== "all" && q.projectId !== projectId) return false;
    if (q.recurrence === "none") return !isOneOffComplete(q);
    return isDueOn(q, today()) && !isCompletedOn(q, today());
  }
  function generatePlan({ projectId = "all", energy = 3, minutes = 120, focus = "balance" }) {
    const candidates = state.quests.filter(q => eligibleForPlan(q, projectId))
      .sort((a,b) => scoreQuest(b, energy, focus) - scoreQuest(a, energy, focus));
    const selected = [];
    let used = 0;
    for (const q of candidates) {
      const cost = Number(q.estimatedMinutes) || 25;
      if (used + cost <= minutes || selected.length === 0) { selected.push(q.id); used += cost; }
      if (selected.length >= 7) break;
    }
    state.dailyPlans[today()] = { questIds: selected, energy: Number(energy), minutes: Number(minutes), focus, projectId, createdAt: new Date().toISOString() };
    saveState();
    return selected;
  }

  async function aiWeeklyReview() {
    if (state.settings.aiMode !== "endpoint") return showToast("AIモードを有効にしてください。", "error");
    try {
      showToast("AIが週間記録を分析しています…");
      const dates = lastNDates(7);
      const dateSet = new Set(dates);
      const context = {
        period: { start: dates[0], end: dates[dates.length - 1] },
        projects: state.projects.map(p => ({ id:p.id, title:p.title, deadline:p.deadline, stats:getProjectStats(p) })),
        completedQuests: state.transactions.filter(t => t.type === "quest" && dateSet.has(t.date)).map(t => ({ date:t.date, title:getQuest(t.questId)?.title || t.note, xp:t.xpDelta })),
        focusMinutes: state.focusSessions.filter(x => dateSet.has(x.date)).reduce((sum,x)=>sum+x.minutes,0),
        currentPlan: state.dailyPlans[today()] || null
      };
      const result = await callAiEndpoint("weekly_review", { context });
      const text = [result.summary, "", "【今週の成果】", ...(result.wins || []).map(x=>`・${x}`), "", "【ボトルネック】", ...(result.bottlenecks || []).map(x=>`・${x}`), "", "【次の一手】", ...(result.nextActions || []).map(x=>`・${x}`)].join("\n");
      state.aiReviews[startOfWeek()] = { ...result, text, createdAt:new Date().toISOString() };
      showToast("AI週間レビューを作成しました。", "success");
      render();
    } catch (error) {
      showToast(`AIレビューに失敗：${error.message}`, "error");
    }
  }

  async function aiReplan() {
    const data = {
      projectId: $("#planner-project").value,
      energy: Number($("#planner-energy").value), minutes: Number($("#planner-minutes").value), focus: $("#planner-focus").value
    };
    if (state.settings.aiMode !== "endpoint") {
      generatePlan(data); showToast("内蔵ロジックで作戦を再編しました。", "success"); render(); return;
    }
    try {
      const candidates = state.quests.filter(q => eligibleForPlan(q, data.projectId)).map(q => ({ id:q.id,title:q.title,due:q.due,priority:q.priority,estimatedMinutes:q.estimatedMinutes,xp:q.xp,category:q.category }));
      const result = await callAiEndpoint("generate_daily_plan", { context: data, quests: candidates });
      const validIds = Array.isArray(result.questIds) ? result.questIds.filter(id => candidates.some(q => q.id === id)) : [];
      if (!validIds.length) throw new Error("questIdsが返されませんでした。");
      state.dailyPlans[today()] = { ...data, questIds: validIds, createdAt: new Date().toISOString(), source: "ai" };
      showToast("AIが今日の作戦を再編しました。", "success"); render();
    } catch (error) {
      generatePlan(data); showToast(`AI再編に失敗。内蔵方式を使用：${error.message}`, "error"); render();
    }
  }

  function projectOptions(includeAll = false) {
    const options = state.projects.map(p => `<option value="${p.id}">${escapeHtml(p.title)}</option>`).join("");
    return `${includeAll ? '<option value="all">すべてのプロジェクト</option>' : ""}${options}`;
  }
  function showToast(message, type = "info") {
    const toast = $("#toast");
    toast.textContent = message;
    toast.style.background = type === "error" ? "#ffe3e8" : type === "success" ? "#dffcef" : "#e8f7ff";
    toast.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("show"), 3000);
  }
  function showMessage(title, body) {
    $("#message-title").textContent = title;
    $("#message-body").textContent = body;
    $("#message-dialog").showModal();
  }
  function navigate(view) {
    $$(".view").forEach(v => v.classList.toggle("active", v.id === `view-${view}`));
    $$(".nav-item").forEach(n => n.classList.toggle("active", n.dataset.view === view));
    const names = { dashboard:"冒険の拠点",projects:"プロジェクト",quests:"クエストボード",planner:"今日の作戦",skills:"スキルツリー",rewards:"報酬ギルド",review:"週間レビュー",settings:"システム設定",goalkeeper:"目標保持（Goal Keeper）" };
    $("#page-title").textContent = names[view] || "QUEST FORGE 2";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function questCard(q, compact = false) {
    const project = getProject(q.projectId);
    const completed = q.recurrence === "none" ? isOneOffComplete(q) : isCompletedOn(q, today());
    const child = Boolean(q.parentId);
    return `<article class="quest-card ${completed ? "completed" : ""} ${child ? "subtask" : ""}" data-id="${q.id}">
      <button class="quest-check" data-action="toggle-quest" data-id="${q.id}" aria-label="${completed ? "未完了へ戻す" : "完了にする"}">${completed ? "✓" : "○"}</button>
      <div><div class="quest-title">${escapeHtml(q.title)}</div>${q.notes ? `<div class="quest-notes">${escapeHtml(q.notes)}</div>` : ""}
        <div class="quest-meta"><span>${escapeHtml(project?.title || "未分類")}</span><span>${recurrenceLabel(q)}</span><span>難易度 ${q.difficulty}</span><span>${escapeHtml(CATEGORY_LABELS[q.category] || "行動")}</span><span>${q.estimatedMinutes}分</span><span>期限 ${formatDate(q.due)}</span>${q.isRecovery ? "<span>RECOVERY</span>" : ""}</div>
      </div>
      <div class="quest-reward"><strong>＋${q.xp} XP</strong><small>＋${Math.ceil(q.xp/2)} G</small>${compact ? "" : `<div class="quest-actions"><button class="icon-button" data-action="move-up" data-id="${q.id}" title="上へ">↑</button><button class="icon-button" data-action="move-down" data-id="${q.id}" title="下へ">↓</button><button class="icon-button" data-action="edit-quest" data-id="${q.id}" title="編集">✎</button><button class="icon-button" data-action="delete-quest" data-id="${q.id}" title="削除">×</button></div>`}</div>
    </article>`;
  }

  function renderHeader() {
    const t = totals(); const level = getLevel(t.xp);
    $("#sidebar-date").textContent = new Intl.DateTimeFormat("ja-JP", { year:"numeric",month:"long",day:"numeric",weekday:"short" }).format(new Date());
    $("#mini-level").textContent = level; $("#mini-xp").textContent = t.xp; $("#mini-gold").textContent = t.gold; $("#mini-shield").textContent = t.shields;
  }
  function renderDashboard() {
    const project = activeProject();
    $("#empty-onboarding").hidden = Boolean(project);
    $("#active-hero").hidden = !project;
    $("#active-project-select").innerHTML = projectOptions(false);
    if (project) $("#active-project-select").value = project.id;
    const stats = getProjectStats(project);
    $("#hero-project-title").textContent = project?.title || "��ロジェクトを登録してください";
    $("#hero-project-description").textContent = project?.description || "複数の目標を別々に管理できます。";
    $("#hero-progress-number").textContent = `${stats.actual}%`;
    $("#actual-progress").textContent = `${stats.actual}%`; $("#scheduled-progress").textContent = `${stats.scheduled}%`;
    $("#actual-progress-bar").style.width = `${stats.actual}%`; $("#scheduled-progress-bar").style.width = `${stats.scheduled}%`;
    $("#progress-gap").textContent = `${stats.gap >= 0 ? "+" : ""}${stats.gap}%`;
    $("#progress-gap").style.color = stats.gap >= 0 ? "var(--success)" : "var(--danger)";
    if (!project) $("#progress-advice").textContent = "目標を登録すると計算されます。";
    else if (stats.gap >= 0) $("#progress-advice").textContent = "予定ライン以上。このペースを維持。";
    else {
      const needXp = Math.max(0, Math.ceil(stats.scheduled / 100 * stats.totalXp - stats.completedXp));
      $("#progress-advice").textContent = `あと${needXp}XPで予定ラインへ復帰。`;
    }
    const streak = getStreak(); $("#streak-days").textContent = streak;
    $("#streak-note").textContent = totals().shields ? `シールド${totals().shields}枚を所持` : "1日1クエストで継続";
    const daySessions = state.focusSessions.filter(s => s.date === today());
    const minutes = daySessions.reduce((s,x) => s + x.minutes, 0);
    const xpToday = state.transactions.filter(t => t.date === today() && t.xpDelta > 0).reduce((s,t) => s + t.xpDelta, 0);
    $("#today-minutes").textContent = minutes; $("#today-xp").textContent = `${xpToday}XP獲得`;
    const terms = THEME_TERMS[project?.theme || "rpg"];
    $("#boss-name").textContent = project ? `${terms.boss}：${project.title}` : "未出現";
    $("#boss-hp-label").textContent = `${stats.remaining} / ${stats.totalXp}`;
    $("#boss-hp-bar").style.width = `${stats.totalXp ? Math.round(stats.remaining / stats.totalXp * 100) : 0}%`;
    $("#boss-message").textContent = stats.totalXp && stats.remaining === 0 ? "討伐完了。目標達成です！" : `${terms.quest}を完了すると、残りHPが減少します。`;

    const plan = state.dailyPlans[today()];
    let planQuests = (plan?.questIds || []).map(getQuest).filter(Boolean).filter(q => q.recurrence === "none" ? !isOneOffComplete(q) : !isCompletedOn(q,today()));
    if (!planQuests.length) planQuests = state.quests.filter(q => eligibleForPlan(q, project?.id || "all")).sort((a,b) => Number(b.priority)-Number(a.priority)).slice(0,4);
    $("#dashboard-plan-list").innerHTML = planQuests.length ? planQuests.map(q => questCard(q,true)).join("") : `<div class="empty-state"><strong>今日のクエストはありません</strong>作戦画面で今日の優先行動を生成してください。</div>`;
    $("#dashboard-project-list").innerHTML = state.projects.length ? state.projects.slice(0,5).map(p => {
      const s = getProjectStats(p); return `<div class="compact-project"><div><strong>${escapeHtml(p.title)}</strong><small>${s.completed}/${s.total}クリア・期限 ${formatDate(p.deadline)}</small><div class="progress-track"><div class="progress-fill" style="width:${s.actual}%"></div></div></div><strong>${s.actual}%</strong></div>`;
    }).join("") : `<div class="empty-state">プロジェクトはまだありません。</div>`;

    const available = state.quests.filter(q => q.recurrence === "none" ? !isOneOffComplete(q) : isDueOn(q,today()) && !isCompletedOn(q,today()));
    $("#timer-quest-select").innerHTML = `<option value="">クエストを選択（任意）</option>${available.map(q => `<option value="${q.id}">${escapeHtml(q.title)}</option>`).join("")}`;
    $("#timer-quest-select").value = state.timer.questId || "";
  }

  function renderProjects() {
    $("#project-grid").innerHTML = state.projects.length ? state.projects.map(p => {
      const s = getProjectStats(p); const active = p.id === state.activeProjectId; const terms = THEME_TERMS[p.theme] || THEME_TERMS.rpg;
      return `<article class="project-card ${active ? "active" : ""}"><span class="eyebrow">${terms.icon} ${escapeHtml(terms.story)}</span><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.description || "完了条件を設定して、クエストを進めます。")}</p><div class="progress-track"><div class="progress-fill" style="width:${s.actual}%"></div></div><div class="project-card-footer"><div><strong>${s.actual}%</strong><small> ・期限 ${formatDate(p.deadline)}</small></div><span class="badge">${p.status === "active" ? "進行中" : p.status === "paused" ? "一時停止" : "達成済み"}</span></div><div class="project-actions"><button class="secondary small" data-action="activate-project" data-id="${p.id}">${active ? "選択中" : "選択"}</button><button class="secondary small" data-action="edit-project" data-id="${p.id}">編集</button><button class="ghost small danger-text" data-action="delete-project" data-id="${p.id}">削除</button></div></article>`;
    }).join("") : `<div class="empty-state"><strong>最初の目標を作りましょう</strong>目標を登録すると、クエストとボス戦が始まります。</div>`;
  }

  function renderQuests() {
    const selectedProject = $("#quest-project-filter")?.value || "all";
    let quests = state.quests.filter(q => selectedProject === "all" || q.projectId === selectedProject);
    if (currentQuestFilter === "active") quests = quests.filter(q => q.recurrence === "none" ? !isOneOffComplete(q) : !isCompletedOn(q,today()));
    if (currentQuestFilter === "completed") quests = quests.filter(q => q.recurrence === "none" ? isOneOffComplete(q) : isCompletedOn(q,today()));
    if (currentQuestFilter === "today") quests = quests.filter(q => isDueOn(q,today()) && !(q.recurrence === "none" ? isOneOffComplete(q) : isCompletedOn(q,today())));
    if (currentQuestFilter === "recurring") quests = quests.filter(q => q.recurrence !== "none");
    quests.sort((a,b) => (a.order-b.order) || (Number(b.priority)-Number(a.priority)) || String(a.due).localeCompare(String(b.due)));
    const roots = quests.filter(q => !q.parentId || !quests.some(x => x.id === q.parentId));
    const ordered = [];
    roots.forEach(root => { ordered.push(root); ordered.push(...quests.filter(q => q.parentId === root.id)); });
    quests.filter(q => !ordered.includes(q)).forEach(q => ordered.push(q));
    $("#quest-list").innerHTML = ordered.length ? ordered.map(q => questCard(q,false)).join("") : `<div class="empty-state"><strong>該当するクエストがありません</strong>フィルターを切り替えるか、新しいクエストを追加してください。</div>`;
  }

  function renderPlanner() {
    const plan = state.dailyPlans[today()];
    const ids = plan?.questIds || [];
    const quests = ids.map(getQuest).filter(Boolean);
    const totalMinutes = quests.reduce((s,q) => s + Number(q.estimatedMinutes || 0),0);
    $("#plan-total").textContent = `${quests.length}件・${totalMinutes}分`;
    $("#planner-result").innerHTML = quests.length ? quests.map(q => questCard(q,true)).join("") : `<div class="empty-state"><strong>今日の作戦は未生成です</strong>体力と使える時間を入力してください。</div>`;
    if (plan) {
      $("#planner-energy").value = plan.energy || 3; $("#energy-label").textContent = `${plan.energy || 3} / 5`;
      $("#planner-minutes").value = plan.minutes || 120; $("#planner-focus").value = plan.focus || "balance";
      if ([...$("#planner-project").options].some(o => o.value === plan.projectId)) $("#planner-project").value = plan.projectId;
    }
  }

  function categoryXp(category) {
    const questIds = new Set(state.quests.filter(q => q.category === category).map(q => q.id));
    return state.transactions.filter(t => t.type === "quest" && questIds.has(t.questId)).reduce((s,t) => s + Math.max(0,Number(t.xpDelta)||0),0);
  }
  function renderSkills() {
    $("#skill-tree").innerHTML = Object.keys(CATEGORY_LABELS).map(category => {
      const xp = categoryXp(category); const level = Math.floor(xp/100)+1; const pct = xp%100;
      return `<article class="skill-card"><div class="skill-head"><div><span class="eyebrow">${CATEGORY_ICONS[category]} ${CATEGORY_LABELS[category]}</span><h3>${CATEGORY_LABELS[category]}の系譜</h3></div><div class="skill-level">Lv.${level}</div></div><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><small>${xp}XP・次のレベルまで${100-pct}XP</small><div class="skill-nodes">${SKILL_NODES[category].map(([threshold,name]) => `<div class="skill-node ${xp>=threshold ? "unlocked" : ""}"><strong>${xp>=threshold ? "◆" : "◇"}</strong>${escapeHtml(name)}<small>${threshold}XP</small></div>`).join("")}</div></article>`;
    }).join("");
  }

  function renderRewards() {
    const t = totals(); $("#wallet-gold").textContent = t.gold; $("#wallet-shields").textContent = t.shields;
    const hasActivity = state.transactions.some(x => x.type === "quest" && x.date === today());
    const opened = state.transactions.some(x => x.type === "chest_daily" && x.date === today());
    $("#daily-chest-status").textContent = opened ? "本日の宝箱は開封済みです。" : hasActivity ? "開封条件を達成しました。" : "クエストを1件完了すると開けられます。";
    $("#open-daily-chest").disabled = !hasActivity || opened;
    $("#reward-shop").innerHTML = state.rewards.map(r => `<article class="reward-card"><div class="reward-icon">${escapeHtml(r.icon||"🎁")}</div><h3>${escapeHtml(r.title)}</h3><p>${escapeHtml(r.description||"")}</p><footer><strong>${r.cost} G</strong><div class="reward-actions"><button class="secondary small" data-action="buy-reward" data-id="${r.id}" ${t.gold<r.cost ? "disabled" : ""}>交換</button><button class="icon-button" data-action="edit-reward" data-id="${r.id}">✎</button>${r.builtIn ? "" : `<button class="icon-button" data-action="delete-reward" data-id="${r.id}">×</button>`}</div></footer></article>`).join("");
    $("#purchase-history").innerHTML = state.purchases.length ? [...state.purchases].reverse().slice(0,20).map(p => `<div class="history-row"><div><strong>${escapeHtml(p.title)}</strong><small>${formatDateTime(p.createdAt)}</small></div><strong>−${p.cost}G</strong></div>`).join("") : `<div class="empty-state">交換履歴はまだありません。</div>`;
  }

  function lastNDates(n=7) { return Array.from({length:n},(_,i)=>addDays(today(),i-(n-1))); }
  function renderReview() {
    const dates = lastNDates(7); const dateSet = new Set(dates);
    const questTx = state.transactions.filter(t => t.type === "quest" && dateSet.has(t.date));
    const xp = questTx.reduce((s,t)=>s+(Number(t.xpDelta)||0),0);
    const minutes = state.focusSessions.filter(s=>dateSet.has(s.date)).reduce((sum,s)=>sum+s.minutes,0);
    const recoveryIds = new Set(state.quests.filter(q=>q.isRecovery).map(q=>q.id));
    const recoveries = questTx.filter(t=>recoveryIds.has(t.questId)).length;
    $("#review-xp").textContent = xp; $("#review-completed").textContent = questTx.length; $("#review-minutes").textContent = minutes; $("#review-recovery").textContent = recoveries;
    const values = dates.map(d => state.transactions.filter(t=>t.date===d).reduce((s,t)=>s+Math.max(0,Number(t.xpDelta)||0),0));
    const max = Math.max(10,...values);
    $("#weekly-chart").innerHTML = dates.map((d,i)=>`<div class="bar-item"><div class="bar-space"><div class="bar" style="height:${Math.max(3,Math.round(values[i]/max*170))}px"></div></div><div class="bar-value">${values[i]}XP</div><div class="bar-label">${formatDate(d,{weekday:"short",day:"numeric"})}</div></div>`).join("");
    const activeDays = dates.filter(d=>questTx.some(t=>t.date===d)).length;
    const topCategory = Object.keys(CATEGORY_LABELS).map(c=>[c,state.transactions.filter(t=>t.type==="quest"&&dateSet.has(t.date)&&getQuest(t.questId)?.category===c).reduce((s,t)=>s+t.xpDelta,0)]).sort((a,b)=>b[1]-a[1])[0];
    const summary = `今週は${activeDays}日行動し、${questTx.length}件のクエストを完了しました。\n獲得XPは${xp}、集中時間は${minutes}分です。\n最も積み上がった能力は「${CATEGORY_LABELS[topCategory?.[0]] || "未記録"}」でした。\n${recoveries ? `${recoveries}回、止まったあとに復帰できています。これは継続の重要な成果です。` : "止まった日は、5分のリカバリークエストから再開できます。"}`;
    $("#weekly-summary").textContent = state.aiReviews[startOfWeek()]?.text || summary;
    const recent = [...state.transactions].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,20);
    $("#activity-log").innerHTML = recent.length ? recent.map(t=>`<div class="history-row"><div><strong>${escapeHtml(t.note||t.type)}</strong><small>${formatDateTime(t.createdAt)}</small></div><strong>${t.xpDelta>0?`+${t.xpDelta}XP`:t.goldDelta<0?`${t.goldDelta}G`:t.shieldDelta?`${t.shieldDelta>0?"+":""}${t.shieldDelta}盾`:""}</strong></div>`).join("") : `<div class="empty-state">活動記録はまだありません。</div>`;
  }

  function renderSettings() {
    $("#setting-timer").value = state.settings.timerMinutes; $("#setting-chest-rate").value = state.settings.chestRate; $("#setting-theme").value = state.settings.theme;
    $("#setting-ai-mode").value = state.settings.aiMode; $("#setting-ai-endpoint").value = state.settings.aiEndpoint || ""; $("#setting-ai-token").value = sessionGet(AI_TOKEN_KEY);
  }
  function renderSelects() {
    const activeId = activeProject()?.id || "";
    const allOptions = projectOptions(true); const normal = projectOptions(false);
    const questFilterValue = $("#quest-project-filter")?.value || "all";
    $("#quest-project-filter").innerHTML = allOptions; $("#quest-project-filter").value = [...$("#quest-project-filter").options].some(o=>o.value===questFilterValue)?questFilterValue:"all";
    const plannerValue = $("#planner-project")?.value || activeId || "all";
    $("#planner-project").innerHTML = allOptions; $("#planner-project").value = [...$("#planner-project").options].some(o=>o.value===plannerValue)?plannerValue:"all";
    $("#quest-project").innerHTML = normal || `<option value="">先に目標を作成</option>`;
    if (activeId && [...$("#quest-project").options].some(o=>o.value===activeId)) $("#quest-project").value = activeId;
  }
  function renderTimer() {
    const min = Math.floor(state.timer.seconds/60).toString().padStart(2,"0"); const sec = (state.timer.seconds%60).toString().padStart(2,"0");
    $("#timer-display").textContent = `${min}:${sec}`; $("#timer-mode-label").textContent = `${state.settings.timerMinutes} MIN`;
  }
  function render() {
    if (!state.activeProjectId && state.projects.length) state.activeProjectId = state.projects[0].id;
    renderSelects(); renderHeader(); renderDashboard(); renderProjects(); renderQuests(); renderPlanner(); renderSkills(); renderRewards(); renderReview(); renderSettings(); renderTimer(); saveState();
    try { document.dispatchEvent(new CustomEvent("questforge:render")); } catch { /* ignore */ }
  }

  function openProjectDialog(project = null) {
    $("#project-form").reset(); $("#project-id").value = project?.id || ""; $("#project-dialog-title").textContent = project ? "目標を編集" : "新しい目標";
    $("#project-title").value = project?.title || ""; $("#project-description").value = project?.description || "";
    $("#project-deadline").value = project?.deadline || addDays(today(),30); $("#project-theme").value = project?.theme || state.settings.theme; $("#project-status").value = project?.status || "active";
    $("#project-generate-quests").checked = !project; $("#project-generate-quests").disabled = Boolean(project);
    $("#project-gk-reason").value = project?.gkReason || "";
    $("#project-gk-future").value = project?.gkFuture || "";
    $("#project-gk-loss").value = project?.gkLoss || "";
    $("#project-gk-mantra").value = project?.gkMantra || "";
    $("#project-gk-firststep").value = project?.gkFirstStep || "";
    $("#project-gk-primary").checked = Boolean(project?.gkPrimary);
    $("#project-dialog").showModal();
  }
  function updateParentOptions(projectId, editingId = "") {
    const options = state.quests.filter(q=>q.projectId===projectId && q.id!==editingId && !q.parentId).map(q=>`<option value="${q.id}">${escapeHtml(q.title)}</option>`).join("");
    $("#quest-parent").innerHTML = `<option value="">なし</option>${options}`;
  }
  function openQuestDialog(q = null) {
    if (!state.projects.length) { showToast("先にプロジェクトを作成してください。","error"); return openProjectDialog(); }
    $("#quest-form").reset(); $("#quest-id").value = q?.id || ""; $("#quest-dialog-title").textContent = q ? "クエスト編集" : "クエスト追加";
    $("#quest-project").value = q?.projectId || activeProject()?.id; updateParentOptions($("#quest-project").value,q?.id||"");
    $("#quest-parent").value = q?.parentId || ""; $("#quest-title").value = q?.title || ""; $("#quest-notes").value = q?.notes || "";
    $("#quest-category").value = q?.category || "planning"; $("#quest-difficulty").value = q?.difficulty || "C"; $("#quest-priority").value = q?.priority || 2;
    $("#quest-minutes").value = q?.estimatedMinutes || 25; $("#quest-due").value = q?.due || today(); $("#quest-recurrence").value = q?.recurrence || "none"; $("#quest-weekly-day").value = q?.weeklyDay ?? weekdayIndex();
    $("#weekly-day-wrap").hidden = $("#quest-recurrence").value !== "weekly"; $("#quest-dialog").showModal();
  }
  function openRewardDialog(r = null) {
    $("#reward-form").reset(); $("#reward-id").value = r?.id || ""; $("#reward-icon").value = r?.icon || "🎁"; $("#reward-title").value = r?.title || ""; $("#reward-description").value = r?.description || ""; $("#reward-cost").value = r?.cost || 100; $("#reward-editor-dialog").showModal();
  }

  function startTutorial() {
    const project = { id:uid(), title:"QUEST FORGEチュートリアル",description:"操作しながら、目標登録・クエスト・報酬の基本を覚える。",deadline:addDays(today(),7),theme:"rpg",status:"active",createdAt:today() };
    state.projects.push(project); state.activeProjectId=project.id;
    const tasks = [
      ["このクエストを完了してXPを獲得する","focus","E",5],
      ["今日の作戦画面で体力と時間を入力する","planning","D",10],
      ["自分のクエストを1件追加する","planning","D",10],
      ["集中タイマーを1回開始する","focus","D",10],
      ["報酬ショップに自分のご褒美を追加する","recovery","D",10]
    ];
    state.quests.push(...tasks.map((x,i)=>({id:uid(),projectId:project.id,parentId:null,title:x[0],notes:"チュートリアルクエスト",category:x[1],difficulty:x[2],xp:XP_BY_DIFFICULTY[x[2]],priority:3,estimatedMinutes:x[3],due:addDays(today(),i),recurrence:"none",weeklyDay:1,completions:[],isRecovery:false,source:"tutorial",order:i,createdAt:new Date().toISOString()})));
    generatePlan({projectId:project.id,energy:3,minutes:60,focus:"easy-start"}); showToast("チュートリアルを開始しました。","success"); render();
  }

  function moveQuest(id,direction) {
    const q=getQuest(id); if(!q)return; const peers=state.quests.filter(x=>x.projectId===q.projectId&&x.parentId===q.parentId).sort((a,b)=>a.order-b.order); const idx=peers.findIndex(x=>x.id===id); const target=peers[idx+direction]; if(!target)return; const tmp=q.order;q.order=target.order;target.order=tmp;render();
  }
  function deleteQuest(id) {
    const q=getQuest(id); if(!q||!confirm(`「${q.title}」を削除しますか？関連するXP・報酬も削除されます。`))return;
    const ids=new Set([id,...state.quests.filter(x=>x.parentId===id).map(x=>x.id)]); state.quests=state.quests.filter(x=>!ids.has(x.id)); state.transactions=state.transactions.filter(t=>!ids.has(t.questId)); Object.values(state.dailyPlans).forEach(p=>p.questIds=p.questIds.filter(x=>!ids.has(x))); render();
  }
  function deleteProject(id) {
    const p=getProject(id); if(!p||!confirm(`「${p.title}」と所属クエストをすべて削除しますか？`))return; const ids=new Set(projectQuests(id).map(q=>q.id)); state.projects=state.projects.filter(x=>x.id!==id);state.quests=state.quests.filter(q=>q.projectId!==id);state.transactions=state.transactions.filter(t=>!ids.has(t.questId));if(state.activeProjectId===id)state.activeProjectId=state.projects[0]?.id||null;render();
  }

  function startTimer() {
    if(timerInterval)return; state.timer.questId=$("#timer-quest-select").value||null;
    timerInterval=setInterval(()=>{state.timer.seconds-=1;if(state.timer.seconds<=0){clearInterval(timerInterval);timerInterval=null;const mins=state.settings.timerMinutes;state.focusSessions.push({id:uid(),date:today(),minutes:mins,questId:state.timer.questId,createdAt:new Date().toISOString()});addTransaction({type:"focus",xpDelta:Math.max(5,Math.floor(mins/5)),goldDelta:0,shieldDelta:0,date:today(),questId:state.timer.questId,note:`集中セッション${mins}分完走`});state.timer.seconds=state.settings.timerMinutes*60;showMessage("集中セッション完了",`${mins}分の集中を記録しました。`);render();}else{renderTimer();saveState();}},1000);
  }
  function pauseTimer(){clearInterval(timerInterval);timerInterval=null;saveState();}
  function resetTimer(){pauseTimer();state.timer.seconds=state.settings.timerMinutes*60;renderTimer();saveState();}

  async function saveProject(event) {
    event.preventDefault(); const id=$("#project-id").value; const existing=getProject(id);
    const project={id:id||uid(),title:$("#project-title").value.trim(),description:$("#project-description").value.trim(),deadline:$("#project-deadline").value,theme:$("#project-theme").value,status:$("#project-status").value,createdAt:existing?.createdAt||today(),gkReason:$("#project-gk-reason").value.trim(),gkFuture:$("#project-gk-future").value.trim(),gkLoss:$("#project-gk-loss").value.trim(),gkMantra:$("#project-gk-mantra").value.trim(),gkFirstStep:$("#project-gk-firststep").value.trim(),gkPrimary:$("#project-gk-primary").checked};
    if(!project.title||!project.deadline)return; if(project.deadline<today()){showToast("期限は今日以降に設定してください。","error");return;}
    if(project.gkPrimary)state.projects.forEach(p=>{if(p.id!==project.id)p.gkPrimary=false;});
    if(existing)Object.assign(existing,project);else{state.projects.push(project);state.activeProjectId=project.id;if($("#project-generate-quests").checked){const generated=await generateQuestsForProject(project);state.quests.push(...generated);}}
    $("#project-dialog").close();showToast(existing?"目標を更新しました。":"新しい冒険を開始しました。","success");render();
  }
  function saveQuest(event){event.preventDefault();const id=$("#quest-id").value;const existing=getQuest(id);const difficulty=$("#quest-difficulty").value;const quest={id:id||uid(),projectId:$("#quest-project").value,parentId:$("#quest-parent").value||null,title:$("#quest-title").value.trim(),notes:$("#quest-notes").value.trim(),category:$("#quest-category").value,difficulty,xp:XP_BY_DIFFICULTY[difficulty],priority:Number($("#quest-priority").value),estimatedMinutes:Number($("#quest-minutes").value)||25,due:$("#quest-due").value,recurrence:$("#quest-recurrence").value,weeklyDay:Number($("#quest-weekly-day").value),completions:existing?.completions||[],isRecovery:existing?.isRecovery||false,source:existing?.source||"manual",order:existing?.order??state.quests.length,createdAt:existing?.createdAt||new Date().toISOString()};if(!quest.title||!quest.projectId)return;
    if(existing){Object.assign(existing,quest);state.transactions.filter(t=>t.type==="quest"&&t.questId===quest.id).forEach(t=>{t.xpDelta=quest.xp;t.goldDelta=Math.ceil(quest.xp/2);});}else state.quests.push(quest);$("#quest-dialog").close();showToast(existing?"クエストを更新しました。":"クエストを追加しました。","success");render();}
  function saveReward(event){event.preventDefault();const id=$("#reward-id").value;const existing=state.rewards.find(r=>r.id===id);const data={id:id||uid(),icon:$("#reward-icon").value||"🎁",title:$("#reward-title").value.trim(),description:$("#reward-description").value.trim(),cost:Number($("#reward-cost").value)||100,builtIn:existing?.builtIn||false};if(existing)Object.assign(existing,data);else state.rewards.push(data);$("#reward-editor-dialog").close();showToast("報酬を保存しました。","success");render();}

  function bindEvents() {
    $$(".nav-item").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
    document.addEventListener("click",event=>{
      const target=event.target.closest("[data-action],[data-view-jump],[data-open-project],[data-close-dialog]");if(!target)return;
      if(target.dataset.viewJump)return navigate(target.dataset.viewJump);
      if("openProject" in target.dataset)return openProjectDialog();
      if(target.dataset.closeDialog)return $("#"+target.dataset.closeDialog).close();
      const {action,id}=target.dataset;
      if(action==="toggle-quest")toggleQuest(id);if(action==="edit-quest")openQuestDialog(getQuest(id));if(action==="delete-quest")deleteQuest(id);if(action==="move-up")moveQuest(id,-1);if(action==="move-down")moveQuest(id,1);
      if(action==="activate-project"){state.activeProjectId=id;showToast("表示プロジェクトを切り替えました。");render();navigate("dashboard");}
      if(action==="edit-project")openProjectDialog(getProject(id));if(action==="delete-project")deleteProject(id);
      if(action==="buy-reward"){const r=state.rewards.find(x=>x.id===id);if(!r||totals().gold<r.cost)return;addTransaction({type:"purchase",xpDelta:0,goldDelta:-r.cost,shieldDelta:0,date:today(),note:`報酬交換：${r.title}`});state.purchases.push({id:uid(),rewardId:r.id,title:r.title,cost:r.cost,createdAt:new Date().toISOString()});showMessage("報酬を交換しました",`${r.title}を受け取りました。実際に楽しむ時間を確保してください。`);render();}
      if(action==="edit-reward")openRewardDialog(state.rewards.find(x=>x.id===id));if(action==="delete-reward"){if(confirm("この報酬を削除しますか？")){state.rewards=state.rewards.filter(x=>x.id!==id);render();}}
    });
    $("#start-tutorial").addEventListener("click",startTutorial);$("#project-form").addEventListener("submit",saveProject);$("#quest-form").addEventListener("submit",saveQuest);$("#reward-form").addEventListener("submit",saveReward);
    $("#open-add-quest").addEventListener("click",()=>openQuestDialog());$("#open-add-reward").addEventListener("click",()=>openRewardDialog());
    $("#active-project-select").addEventListener("change",e=>{state.activeProjectId=e.target.value;render();});$("#quest-project-filter").addEventListener("change",renderQuests);
    $$(".filter-chip").forEach(c=>c.addEventListener("click",()=>{currentQuestFilter=c.dataset.filter;$$(".filter-chip").forEach(x=>x.classList.toggle("active",x===c));renderQuests();}));
    $("#quest-project").addEventListener("change",e=>updateParentOptions(e.target.value,$("#quest-id").value));$("#quest-recurrence").addEventListener("change",e=>$("#weekly-day-wrap").hidden=e.target.value!=="weekly");
    $("#planner-energy").addEventListener("input",e=>$("#energy-label").textContent=`${e.target.value} / 5`);
    $("#planner-form").addEventListener("submit",e=>{e.preventDefault();generatePlan({projectId:$("#planner-project").value,energy:Number($("#planner-energy").value),minutes:Number($("#planner-minutes").value),focus:$("#planner-focus").value});showToast("今日の作戦を生成しました。","success");render();});$("#ai-replan").addEventListener("click",aiReplan);
    $("#timer-quest-select").addEventListener("change",e=>{state.timer.questId=e.target.value||null;saveState();});$("#timer-start").addEventListener("click",startTimer);$("#timer-pause").addEventListener("click",pauseTimer);$("#timer-reset").addEventListener("click",resetTimer);
    $("#open-daily-chest").addEventListener("click",()=>{rollChest("daily",null,true);render();});
    $("#game-settings-form").addEventListener("submit",e=>{e.preventDefault();state.settings.timerMinutes=clamp(Number($("#setting-timer").value)||25,5,120);state.settings.chestRate=clamp(Number($("#setting-chest-rate").value)||0,0,100);state.settings.theme=$("#setting-theme").value;state.timer.seconds=state.settings.timerMinutes*60;showToast("ゲーム設定を保存しました。","success");render();});
    $("#ai-settings-form").addEventListener("submit",e=>{e.preventDefault();state.settings.aiMode=$("#setting-ai-mode").value;state.settings.aiEndpoint=$("#setting-ai-endpoint").value.trim();const token=$("#setting-ai-token").value;sessionSet(AI_TOKEN_KEY,token);showToast("AI設定を保存しました。","success");render();});
    $("#test-ai-endpoint").addEventListener("click",async()=>{try{const result=await callAiEndpoint("health_check",{message:"QUEST FORGE connection test"});showMessage("接続成功",result.message||"AIエンドポイントから応答がありました。");}catch(e){showMessage("接続できませんでした",e.message);}});
    $("#ai-weekly-review").addEventListener("click",aiWeeklyReview);$("#copy-review").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("#weekly-summary").textContent);showToast("週間サマリーをコピーしました。","success");}catch{showToast("コピーできませんでした。","error");}});
    $("#export-data").addEventListener("click",()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`quest-forge-v3-${today()}.json`;a.click();URL.revokeObjectURL(a.href);});
    $("#import-data").addEventListener("change",event=>{const file=event.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=()=>{try{const imported=JSON.parse(reader.result);state=normalizeState(imported);showToast("バックアップを復元しました。","success");render();}catch{showToast("JSONを読み込めませんでした。","error");}};reader.readAsText(file);});
    $("#migrate-v1").addEventListener("click",()=>{migrateLegacy(false);render();});
    $("#reset-data").addEventListener("click",()=>{if(!confirm("すべての目標・クエスト・XP・報酬を初期化しますか？"))return;pauseTimer();state=defaultState();try{localStorage.removeItem(STORAGE_KEY);}catch{}render();navigate("dashboard");});
    window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredInstallPrompt=e;$("#install-app").hidden=false;});$("#install-app").addEventListener("click",async()=>{if(!deferredInstallPrompt)return;deferredInstallPrompt.prompt();await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;$("#install-app").hidden=true;});
  }

  window.QuestForgeApp = {
    getState: () => structuredClone(state),
    replaceState: (nextState) => { state = normalizeState(nextState); state.version = 3; render(); },
    showToast, showMessage, render, saveState,
    raw: () => state,
    commit: () => { saveState(); render(); },
    navigate,
    helpers: { today, dateKey, addDays, daysBetween, formatDate, formatDateTime, escapeHtml, uid, activeProject, getProject }
  };

  function initialize() {
    try { if(state.projects.length===0 && localStorage.getItem(LEGACY_KEY) && !localStorage.getItem(STORAGE_KEY) && !localStorage.getItem(V2_KEY)) migrateLegacy(true); } catch { /* opaque origin */ }
    if(!state.timer.seconds)state.timer.seconds=state.settings.timerMinutes*60;
    bindEvents();render();
    const initialView = location.hash.replace("#", "");
    if (["dashboard","projects","quests","planner","skills","rewards","review","settings"].includes(initialView)) navigate(initialView);
    window.addEventListener("hashchange", () => { const view=location.hash.replace("#",""); if (["dashboard","projects","quests","planner","skills","rewards","review","settings"].includes(view)) navigate(view); });
    if("serviceWorker" in navigator && location.protocol!=="file:")navigator.serviceWorker.register("service-worker.js").catch(()=>{});
  }
  initialize();
})();
