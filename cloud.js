(() => {
  "use strict";

  const PRE_CLOUD_BACKUP_KEY = "quest-forge-v3-precloud-backup";
  const STATUS = {
    local: "ローカル保存",
    connecting: "接続中…",
    synced: "同期済み",
    saving: "保存中…",
    offline: "オフライン",
    error: "同期エラー"
  };

  const cloud = {
    config: null,
    client: null,
    session: null,
    user: null,
    ready: false,
    applyingRemote: false,
    saveTimer: null,
    lastRemoteUpdate: null,
    channel: null,

    async init() {
      this.bindUi();
      this.setStatus("connecting");
      try {
        const response = await fetch("/api/config", { cache: "no-store" });
        if (!response.ok) throw new Error("クラウド設定を取得できません。");
        this.config = await response.json();
        if (!this.config.supabaseUrl || !this.config.supabaseAnonKey) {
          this.setStatus("local", "クラウド環境変数が未設定です。ローカル保存で利用できます。");
          this.renderAccount();
          return;
        }
        if (!window.supabase?.createClient) throw new Error("Supabaseクライアントを読み込めません。");
        this.client = window.supabase.createClient(this.config.supabaseUrl, this.config.supabaseAnonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });

        const { data, error } = await this.client.auth.getSession();
        if (error) throw error;
        this.session = data.session;
        this.user = data.session?.user || null;

        this.client.auth.onAuthStateChange(async (_event, session) => {
          this.session = session;
          this.user = session?.user || null;
          await this.handleSessionChange();
        });

        await this.handleSessionChange();
        window.addEventListener("online", () => this.user ? this.pullAndCompare() : this.setStatus("local"));
        window.addEventListener("offline", () => this.setStatus("offline"));
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden && this.user && navigator.onLine) this.pullAndCompare();
        });
      } catch (error) {
        console.error(error);
        this.setStatus("error", error.message);
        this.renderAccount();
      }
    },

    bindUi() {
      document.addEventListener("click", async (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.id === "open-auth" || button.id === "account-button") document.querySelector("#auth-dialog")?.showModal();
        if (button.id === "sign-out") await this.signOut();
        if (button.id === "sync-now") await this.pullAndCompare(true);
        if (button.id === "enable-push") await this.enablePush();
        if (button.id === "test-notification") await this.testNotification();
      });

      document.querySelector("#auth-signin")?.addEventListener("click", () => this.submitAuth("signin"));
      document.querySelector("#auth-signup")?.addEventListener("click", () => this.submitAuth("signup"));
      document.querySelector("#notification-settings-form")?.addEventListener("submit", (event) => {
        event.preventDefault();
        this.saveNotificationSettings();
      });
    },

    async handleSessionChange() {
      this.renderAccount();
      if (!this.user) {
        this.ready = false;
        this.unsubscribeRealtime();
        this.setStatus("local", "ログインすると複数端末で同期できます。");
        return;
      }
      this.setStatus("connecting");
      await this.initialSync();
      await this.loadNotificationSettings();
      this.subscribeRealtime();
    },

    async submitAuth(mode) {
      if (!this.client) return this.notify("クラウド設定が未完了です。", "error");
      const email = document.querySelector("#auth-email")?.value.trim();
      const password = document.querySelector("#auth-password")?.value || "";
      if (!email || password.length < 8) return this.notify("メールアドレスと8文字以上のパスワードを入力してください。", "error");
      this.setAuthMessage("処理中…");
      try {
        const result = mode === "signup"
          ? await this.client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } })
          : await this.client.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        if (mode === "signup" && !result.data.session) {
          this.setAuthMessage("確認メールを送信しました。メール内のリンクを開いてください。");
        } else {
          document.querySelector("#auth-dialog")?.close();
          this.setAuthMessage("");
          this.notify("ログインしました。", "success");
        }
      } catch (error) {
        this.setAuthMessage(error.message || "認証に失敗しました。", true);
      }
    },

    async signOut() {
      if (!this.client) return;
      await this.client.auth.signOut();
      this.notify("ログアウトしました。端末内データは残っています。", "success");
    },

    async initialSync() {
      try {
        const { data, error } = await this.client
          .from("app_states")
          .select("state,revision,updated_at")
          .eq("user_id", this.user.id)
          .maybeSingle();
        if (error) throw error;

        if (data?.state) {
          try {
            localStorage.setItem(PRE_CLOUD_BACKUP_KEY, JSON.stringify(window.QuestForgeApp?.getState?.() || {}));
          } catch {}
          this.applyingRemote = true;
          window.QuestForgeApp?.replaceState?.(data.state, { source: "cloud" });
          this.applyingRemote = false;
          this.lastRemoteUpdate = data.updated_at;
          this.ready = true;
          this.setStatus("synced");
        } else {
          this.ready = true;
          await this.pushState(window.QuestForgeApp?.getState?.());
        }
      } catch (error) {
        console.error(error);
        this.ready = false;
        this.setStatus("error", error.message);
      }
    },

    queueSave(nextState) {
      if (!this.ready || !this.user || this.applyingRemote || !navigator.onLine) return;
      clearTimeout(this.saveTimer);
      this.setStatus("saving");
      this.saveTimer = setTimeout(() => this.pushState(nextState), 900);
    },

    async pushState(nextState) {
      if (!this.client || !this.user || !nextState) return;
      try {
        this.setStatus("saving");
        const now = new Date().toISOString();
        const payload = {
          user_id: this.user.id,
          state: nextState,
          revision: Date.now(),
          updated_at: now
        };
        const { error } = await this.client.from("app_states").upsert(payload, { onConflict: "user_id" });
        if (error) throw error;
        this.lastRemoteUpdate = now;
        this.setStatus("synced");
      } catch (error) {
        console.error(error);
        this.setStatus("error", error.message);
      }
    },

    async pullAndCompare(force = false) {
      if (!this.client || !this.user || !navigator.onLine) return;
      try {
        this.setStatus("connecting");
        const { data, error } = await this.client
          .from("app_states")
          .select("state,updated_at")
          .eq("user_id", this.user.id)
          .maybeSingle();
        if (error) throw error;
        if (!data?.state) return this.pushState(window.QuestForgeApp?.getState?.());
        const remoteTime = Date.parse(data.updated_at || 0);
        const lastTime = Date.parse(this.lastRemoteUpdate || 0);
        if (force || remoteTime > lastTime + 500) {
          this.applyingRemote = true;
          window.QuestForgeApp?.replaceState?.(data.state, { source: "cloud" });
          this.applyingRemote = false;
          this.lastRemoteUpdate = data.updated_at;
        }
        this.setStatus("synced");
        if (force) this.notify("クラウドから最新データを取得しました。", "success");
      } catch (error) {
        console.error(error);
        this.setStatus("error", error.message);
      }
    },

    subscribeRealtime() {
      this.unsubscribeRealtime();
      if (!this.client || !this.user) return;
      this.channel = this.client
        .channel(`quest-forge-state-${this.user.id}`)
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "app_states",
          filter: `user_id=eq.${this.user.id}`
        }, (payload) => {
          const updatedAt = payload.new?.updated_at;
          if (Date.parse(updatedAt || 0) > Date.parse(this.lastRemoteUpdate || 0) + 500) this.pullAndCompare();
        })
        .subscribe();
    },

    unsubscribeRealtime() {
      if (this.channel && this.client) this.client.removeChannel(this.channel);
      this.channel = null;
    },

    async getAccessToken() {
      if (!this.client) return "";
      const { data } = await this.client.auth.getSession();
      return data.session?.access_token || "";
    },

    async loadNotificationSettings() {
      if (!this.client || !this.user) return;
      const { data } = await this.client
        .from("notification_settings")
        .select("morning_enabled,evening_enabled,due_enabled")
        .eq("user_id", this.user.id)
        .maybeSingle();
      document.querySelector("#notify-morning").checked = data?.morning_enabled ?? true;
      document.querySelector("#notify-evening").checked = data?.evening_enabled ?? true;
      document.querySelector("#notify-due").checked = data?.due_enabled ?? true;
      this.renderPushStatus();
    },

    async saveNotificationSettings() {
      if (!this.client || !this.user) return this.notify("通知設定にはログインが必要です。", "error");
      const payload = {
        user_id: this.user.id,
        morning_enabled: document.querySelector("#notify-morning").checked,
        evening_enabled: document.querySelector("#notify-evening").checked,
        due_enabled: document.querySelector("#notify-due").checked,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Tokyo",
        updated_at: new Date().toISOString()
      };
      const { error } = await this.client.from("notification_settings").upsert(payload, { onConflict: "user_id" });
      if (error) return this.notify(error.message, "error");
      this.notify("通知設定を保存しました。", "success");
    },

    async enablePush() {
      if (!this.client || !this.user) return this.notify("プッシュ通知にはログインが必要です。", "error");
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return this.notify("このブラウザはプッシュ通知に対応していません。", "error");
      if (!this.config?.vapidPublicKey) return this.notify("VAPID公開鍵が未設定です。", "error");
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("通知が許可されませんでした。");
        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: this.urlBase64ToUint8Array(this.config.vapidPublicKey)
          });
        }
        const json = subscription.toJSON();
        const { error } = await this.client.from("push_subscriptions").upsert({
          user_id: this.user.id,
          endpoint: json.endpoint,
          p256dh: json.keys?.p256dh,
          auth: json.keys?.auth,
          user_agent: navigator.userAgent,
          updated_at: new Date().toISOString()
        }, { onConflict: "endpoint" });
        if (error) throw error;
        await this.saveNotificationSettings();
        this.renderPushStatus(true);
        this.notify("プッシュ通知を有効にしました。", "success");
      } catch (error) {
        this.notify(error.message, "error");
      }
    },

    async testNotification() {
      if (!("serviceWorker" in navigator)) return this.notify("Service Workerが利用できません。", "error");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return this.notify("通知を許可してください。", "error");
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification("QUEST FORGE 3", {
        body: "通知テスト成功。次の一手をクエストに変えましょう。",
        icon: "/icon.svg",
        badge: "/icon.svg",
        tag: "quest-forge-test",
        data: { url: "/" }
      });
    },

    async renderPushStatus(forceEnabled = false) {
      const element = document.querySelector("#push-status");
      if (!element) return;
      let enabled = forceEnabled;
      try {
        const registration = await navigator.serviceWorker?.ready;
        enabled = enabled || Boolean(await registration?.pushManager?.getSubscription());
      } catch {}
      const permission = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
      element.textContent = enabled ? "有効" : permission === "denied" ? "ブラウザで拒否されています" : permission === "unsupported" ? "非対応" : "未設定";
      element.dataset.enabled = enabled ? "true" : "false";
    },

    setStatus(key, detail = "") {
      const text = STATUS[key] || key;
      const top = document.querySelector("#cloud-status");
      const settings = document.querySelector("#cloud-status-detail");
      if (top) {
        top.textContent = text;
        top.dataset.state = key;
        top.title = detail || text;
      }
      if (settings) settings.textContent = detail || text;
    },

    renderAccount() {
      const signedIn = Boolean(this.user);
      const email = this.user?.email || "未ログイン";
      document.querySelector("#account-email")?.replaceChildren(document.createTextNode(email));
      document.querySelector("#open-auth")?.toggleAttribute("hidden", signedIn);
      document.querySelector("#sign-out")?.toggleAttribute("hidden", !signedIn);
      document.querySelector("#sync-now")?.toggleAttribute("disabled", !signedIn);
      const topButton = document.querySelector("#account-button");
      if (topButton) topButton.textContent = signedIn ? email.split("@")[0] : "ログイン";
    },

    setAuthMessage(message, isError = false) {
      const element = document.querySelector("#auth-message");
      if (!element) return;
      element.textContent = message;
      element.dataset.error = isError ? "true" : "false";
    },

    notify(message, type = "info") {
      if (window.QuestForgeApp?.showToast) window.QuestForgeApp.showToast(message, type);
      else console.log(message);
    },

    urlBase64ToUint8Array(base64String) {
      const padding = "=".repeat((4 - base64String.length % 4) % 4);
      const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
      const rawData = atob(base64);
      return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
    }
  };

  window.QuestForgeCloud = cloud;
  window.addEventListener("DOMContentLoaded", () => cloud.init(), { once: true });
})();
