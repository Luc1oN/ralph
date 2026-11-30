// RALPH two-device realtime + access test against the real Supabase project.
//
// Simulates three independent devices (each its own anonymous session, in memory):
//   A = first member, B = invited member, C = a stranger with no invitation.
// Checks: invite redemption, B sees A's entry live, A sees B's edit live with B's
// attribution, deletes propagate, and C receives nothing (RLS applies to Realtime).
//
// Needs: anonymous sign-ins enabled, and setup temporarily open so the test can create
// its own throwaway household:
//   update ralph_private.settings set allow_new_households = true;
// Afterwards clean up (see README "Testing"):
//   delete from public.households where name = 'RALPH realtime test';
//   update ralph_private.settings set allow_new_households = false;  -- if Ralph's Pack exists
//
// Run: node scripts/realtime-test.mjs
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://tfnlygofikamyoscdrik.supabase.co";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_f72FSioQbY_-p8l-sJgsQw_dXg8S5Vp";

const device = () =>
  createClient(URL, KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { transport: WebSocket },
  });

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${msg}`);
  if (!cond) failures++;
};
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function waitFor(events, predicate, ms = 10_000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      const hit = events.find(predicate);
      if (hit) return resolve({ hit, ms: Date.now() - started });
      if (Date.now() - started > ms) return resolve(null);
      setTimeout(tick, 50);
    };
    tick();
  });
}

function listen(client, householdId, label) {
  const events = [];
  return new Promise((resolve, reject) => {
    let subscribed = false;
    let ready = false;
    const done = () => subscribed && ready && resolve({ ch, events });
    const ch = client
      .channel(`test-${label}-${Date.now()}`)
      // Realtime reports SUBSCRIBED before the database stream is attached; this system
      // message ("Subscribed to PostgreSQL") is the real ready signal.
      .on("system", {}, (m) => {
        if (m?.extension === "postgres_changes" && m?.status === "ok") {
          ready = true;
          done();
        }
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "activities", filter: `household_id=eq.${householdId}` }, (p) => events.push(p))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "activities", filter: `household_id=eq.${householdId}` }, (p) => events.push(p))
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "activities" }, (p) => events.push(p))
      .subscribe((status, err) => {
        if (status === "SUBSCRIBED") {
          subscribed = true;
          done();
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") reject(err ?? new Error(`${label}: ${status}`));
      });
  });
}

async function main() {
  console.log("RALPH realtime test");
  const A = device();
  const B = device();
  const C = device();

  must(await A.auth.signInAnonymously(), "A sign-in");
  must(await B.auth.signInAnonymously(), "B sign-in");
  must(await C.auth.signInAnonymously(), "C sign-in");
  for (const d of [A, B, C]) {
    const { data } = await d.auth.getSession();
    d.realtime.setAuth(data.session.access_token);
  }

  const created = must(
    await A.rpc("ralph_create_household", { p_household_name: "RALPH realtime test", p_member_name: "Tester A", p_pet: { name: "Testdog" } }),
    "create household (is setup open?)",
  );
  const hid = created.household_id;
  ok(Boolean(hid), "A created a test household");

  const invite = must(await A.rpc("ralph_create_invitation", { p_kind: "member", p_display_name: "Tester B" }), "invite");
  const joined = must(await B.rpc("ralph_redeem_invitation", { p_code: invite.code, p_display_name: "Tester B" }), "redeem");
  ok(joined.household_id === hid, "B redeemed the invitation");
  const again = await C.rpc("ralph_redeem_invitation", { p_code: invite.code, p_display_name: "Stranger" });
  ok(again.error?.message === "already_used", "C cannot reuse the same invitation");

  const listenB = await listen(B, hid, "B");
  const listenA = await listen(A, hid, "A");
  const listenC = await listen(C, hid, "C");
  ok(true, "A, B and C subscribed to live changes");

  const id = crypto.randomUUID();
  must(
    await A.from("activities").insert({
      id, household_id: hid, pet_id: created.pet_id, category: "toilet", occurred_at: new Date().toISOString(),
      details: { type: "wee", location: "outdoors", outcome: "success" },
    }),
    "A insert",
  );
  const gotInsert = await waitFor(listenB.events, (e) => e.eventType === "INSERT" && e.new.id === id);
  ok(Boolean(gotInsert), `B received A's new entry live${gotInsert ? ` (${gotInsert.ms} ms)` : ""}`);
  ok(gotInsert?.hit.new.created_by === created.member_id, "…attributed to A");

  must(await B.from("activities").update({ notes: "edited on device B" }).eq("id", id), "B update");
  const gotUpdate = await waitFor(listenA.events, (e) => e.eventType === "UPDATE" && e.new.id === id && e.new.notes === "edited on device B");
  ok(Boolean(gotUpdate), `A received B's edit live${gotUpdate ? ` (${gotUpdate.ms} ms)` : ""}`);
  ok(gotUpdate?.hit.new.updated_by === joined.member_id && gotUpdate?.hit.new.created_by === created.member_id, "…edit attributed to B, creation still A");

  must(await A.from("activities").delete().eq("id", id), "A delete");
  const gotDelete = await waitFor(listenB.events, (e) => e.eventType === "DELETE" && e.old.id === id);
  ok(Boolean(gotDelete), `B received the delete live${gotDelete ? ` (${gotDelete.ms} ms)` : ""}`);

  const cSaw = listenC.events.filter((e) => e.eventType !== "DELETE");
  ok(cSaw.length === 0, "C (no invitation) received none of the household's entries");
  const cRead = await C.from("activities").select("id").eq("household_id", hid);
  ok((cRead.data ?? []).length === 0, "C cannot read the household's data");
  const cWrite = await C.from("activities").insert({
    household_id: hid, pet_id: created.pet_id, category: "meal", occurred_at: new Date().toISOString(), details: { meal_type: "dinner" },
  });
  ok(Boolean(cWrite.error), "C cannot write into the household");

  for (const d of [A, B, C]) await d.removeAllChannels();
  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll realtime checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error("Test could not run:", e.message);
  process.exit(2);
});
