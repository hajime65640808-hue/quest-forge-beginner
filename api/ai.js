import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";

const QUEST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    quests: {
      type: "array",
      minItems: 4,
      maxItems: 16,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string", minLength: 1, maxLength: 120 },
          notes: { type: "string", maxLength: 600 },
          category: { type: "string", enum: ["planning", "writing", "focus", "business", "health", "emotion", "recovery"] },
          difficulty: { type: "string", enum: ["E", "D", "C", "B", "A", "S"] },
          priority: { type: "integer", minimum: 1, maximum: 3 },
          estimatedMinutes: { type: "integer", minimum: 5, maximum: 480 },
          due: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }
        },
        required: ["title", "notes", "category", "difficulty", "priority", "estimatedMinutes", "due"]
      }
    }
  },
  required: ["quests"]
};

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    questIds: { type: "array", minItems: 1, maxItems: 7, items: { type: "string" } },
    rationale: { type: "string", maxLength: 500 }
  },
  required: ["questIds", "rationale"]
};

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string", maxLength: 1000 },
    wins: { type: "array", maxItems: 5, items: { type: "string" } },
    bottlenecks: { type: "array", maxItems: 5, items: { type: "string" } },
    nextActions: { type: "array", minItems: 1, maxItems: 5, items: { type: "string" } }
  },
  required: ["summary", "wins", "bottlenecks", "nextActions"]
};

function json(response, status, body) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  return response.status(status).json(body);
}

async function authenticate(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) throw Object.assign(new Error("ログインが必要です。"), { status: 401 });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw Object.assign(new Error("Supabaseのサーバー設定が不足しています。"), { status: 500 });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw Object.assign(new Error("セッションを確認できません。再ログインしてください。"), { status: 401 });
  return { user: data.user, admin };
}

async function enforceDailyLimit(admin, userId) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const { count, error } = await admin
    .from("ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", start.toISOString());
  if (error) throw error;
  const limit = Number(process.env.AI_DAILY_LIMIT || 40);
  if ((count || 0) >= limit) throw Object.assign(new Error(`本日のAI利用上限（${limit}回）に達しました。`), { status: 429 });
}

async function recordUsage(admin, userId, action, model, responseId) {
  await admin.from("ai_usage").insert({ user_id: userId, action, model, response_id: responseId || null });
}

function promptFor(action, body) {
  const shared = `あなたは目標達成RPGアプリ「QUEST FORGE」のゲームマスターです。日本語で回答してください。\n
行動科学上の原則：\n- 大きな目標を、完了条件が明確な5〜90分の行動へ分解する。\n- 期限、依存関係、成果への影響を考慮する。\n- 難易度は成功確率が概ね65〜80%になる範囲を優先する。\n- 罰や罪悪感を強めず、失敗後に再開できるリカバリー行動を含める。\n- 曖昧な精神論ではなく、手を動かせる成果物・行動にする。`;

  if (action === "decompose_goal") {
    return `${shared}\n\n次の目標を、期限までに実行できるクエストへ分解してください。最初の着手、主要成果物、検証、最終確認を含めてください。期限は必ずYYYY-MM-DDで返してください。\n\n入力：${JSON.stringify(body.goal)}`;
  }
  if (action === "generate_daily_plan") {
    return `${shared}\n\n候補クエストから、現在の体力・使える時間・重点に合う今日の作戦を選んでください。合計時間を上限に近づけつつ超えないようにし、着手しやすいクエストを先頭にしてください。返すIDは候補に存在するものだけにしてください。\n\n入力：${JSON.stringify({ context: body.context, quests: body.quests })}`;
  }
  if (action === "weekly_review") {
    return `${shared}\n\n1週間の記録を分析し、責めずに事実を整理してください。成果、ボトルネック、次週の具体的な最初の行動を示してください。\n\n入力：${JSON.stringify(body.context)}`;
  }
  throw Object.assign(new Error("未対応のactionです。"), { status: 400 });
}

export default async function handler(request, response) {
  if (request.method !== "POST") return json(response, 405, { error: "POSTのみ対応しています。" });
  try {
    const { action } = request.body || {};
    const { user, admin } = await authenticate(request);
    if (action === "health_check") return json(response, 200, { message: "AIバックエンドと認証に接続できました。", user: user.email });

    if (!process.env.OPENAI_API_KEY) throw Object.assign(new Error("OPENAI_API_KEYが未設定です。"), { status: 500 });
    await enforceDailyLimit(admin, user.id);

    const schemas = {
      decompose_goal: { name: "quest_decomposition", schema: QUEST_SCHEMA },
      generate_daily_plan: { name: "daily_plan", schema: PLAN_SCHEMA },
      weekly_review: { name: "weekly_review", schema: REVIEW_SCHEMA }
    };
    const format = schemas[action];
    if (!format) throw Object.assign(new Error("未対応のactionです。"), { status: 400 });

    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const model = process.env.OPENAI_MODEL || "gpt-5.6-luna";
    const result = await client.responses.create({
      model,
      input: promptFor(action, request.body || {}),
      text: {
        format: {
          type: "json_schema",
          name: format.name,
          strict: true,
          schema: format.schema
        }
      }
    });

    const parsed = JSON.parse(result.output_text || "{}");
    await recordUsage(admin, user.id, action, model, result.id);
    return json(response, 200, parsed);
  } catch (error) {
    console.error(error);
    return json(response, error.status || 500, { error: error.message || "AI処理に失敗しました。" });
  }
}
