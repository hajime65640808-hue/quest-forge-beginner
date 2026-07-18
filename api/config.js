export default function handler(_request, response) {
  response.setHeader("Cache-Control", "no-store, max-age=0");
  response.status(200).json({
    appVersion: "4.0.0-beginner",
    supabaseUrl: process.env.SUPABASE_URL || "",
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || ""
  });
}
