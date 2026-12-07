// ralph-push: sends RALPH's reminder notifications.
//
// Two callers:
// - pg_cron (via ralph_private.push_tick) with the x-ralph-cron secret: send every reminder that
//   has just come due to every device in its household that has notifications on.
// - A signed-in device, from Settings: { action: "key" } returns the public key to subscribe with
//   (making the keys on first use); { action: "test" } sends a test to that device only.
//
// Deployed with verify_jwt off because it checks both callers itself. It talks to the database only
// through the ralph_push_* functions, which only the service role can run.

import { generateVapidKeys, sendPush, type Subscription, type VapidKeys } from "./webpush.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// VAPID contact: the app's own address (Apple and others accept an https URL here).
const SUBJECT = "https://luc1on.github.io/ralph/";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Job = Subscription & { subscription_id: string; payload: Record<string, unknown> };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name} failed: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** The VAPID keys, made on the first run and kept in the database (first writer wins). */
async function vapidKeys(): Promise<VapidKeys> {
  type Stored = { public_key: string | null; private_jwk: JsonWebKey | null };
  let stored = await rpc<Stored>("ralph_push_keys");
  if (!stored?.public_key || !stored.private_jwk) {
    const fresh = await generateVapidKeys();
    stored = await rpc<Stored>("ralph_push_set_keys", { p_public: fresh.publicKey, p_private: fresh.privateJwk });
  }
  return { publicKey: stored.public_key!, privateJwk: stored.private_jwk! };
}

async function deliver(jobs: Job[], keys: VapidKeys) {
  const results = await Promise.all(
    jobs.map(async (j) => {
      try {
        const r = await sendPush(j, j.payload, keys, SUBJECT);
        if (r.status >= 300) console.warn("push rejected", r.status, new URL(j.endpoint).host, r.detail);
        return { id: j.subscription_id, status: r.status };
      } catch (e) {
        console.error("push failed", new URL(j.endpoint).host, String(e));
        return { id: j.subscription_id, status: 0 };
      }
    }),
  );
  if (results.length) await rpc("ralph_push_report", { p_results: results });
  const sent = results.filter((r) => r.status >= 200 && r.status < 300).length;
  return { sent, failed: results.length - sent, statuses: results.map((r) => r.status) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  try {
    const cronSecret = req.headers.get("x-ralph-cron");
    if (cronSecret) {
      if (!(await rpc<boolean>("ralph_push_check_secret", { p_secret: cronSecret }))) {
        return json({ error: "Forbidden" }, 403);
      }
      const keys = await vapidKeys();
      const jobs = await rpc<Job[]>("ralph_push_claim_due");
      return json(await deliver(jobs ?? [], keys));
    }

    // A signed-in device.
    const { action } = (await req.json().catch(() => ({}))) as { action?: string };
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const who = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!token || !who.ok) return json({ error: "Sign in first" }, 401);
    const user = (await who.json()) as { id?: string };
    if (!user.id) return json({ error: "Sign in first" }, 401);

    const keys = await vapidKeys();
    if (action === "key") return json({ publicKey: keys.publicKey });
    if (action !== "test") return json({ error: "Unknown action" }, 400);
    const jobs = await rpc<Job[]>("ralph_push_test_jobs", { p_auth_user: user.id });
    if (!jobs?.length) return json({ error: "Notifications aren't on for this device" }, 404);
    return json(await deliver(jobs, keys));
  } catch (e) {
    console.error(String(e));
    return json({ error: "Couldn't send" }, 500);
  }
});
