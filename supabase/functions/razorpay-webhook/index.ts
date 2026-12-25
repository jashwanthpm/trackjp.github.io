// Supabase Edge Function: razorpay-webhook
// Razorpay calls this when a payment succeeds. Only messages signed with the webhook secret are accepted.
// Needs the function secret RAZORPAY_WEBHOOK_SECRET, the same value as in Razorpay → Settings → Webhooks.
// Deploy with JWT checking off: Razorpay does not send a Supabase login.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle } from "./handler.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve((req) =>
  handle(req, Deno.env.get("RAZORPAY_WEBHOOK_SECRET"), {
    async get(userId) {
      const { data, error } = await sb.from("subscriptions")
        .select("plan_type,status,expires_at,razorpay_order_id").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data;
    },
    async save(row) {
      const { error } = await sb.from("subscriptions").upsert(row);
      if (error) throw error;
    },
  })
);
