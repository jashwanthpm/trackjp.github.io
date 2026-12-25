// The rules for turning a Razorpay message into a paid plan. Kept free of Supabase imports so it can be tested alone:
//   node --test tests/razorpay/webhook.test.mjs
export type Plan = { plan_type: string | null; status: string | null; expires_at: string | null; razorpay_order_id: string | null };
export type Store = {
  get(userId: string): Promise<Plan | null>;
  save(row: { user_id: string; plan_type: string; status: string; expires_at: string; razorpay_order_id: string; updated_at: string }): Promise<void>;
};

// What was really paid decides the plan. The notes on a payment can be changed in the buyer's browser.
// Keep in step with the prices in create-razorpay-order. Amounts are in paise.
const PRICES = new Map<unknown, { plan: string; months: number }>([
  [15000, { plan: "monthly", months: 1 }],
  [149900, { plan: "yearly", months: 12 }],
]);
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reply = (status: number, body: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function signedByRazorpay(raw: Uint8Array, signature: string, secret: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const sent = Uint8Array.from(signature.match(/../g)!, (h) => parseInt(h, 16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, sent, raw as BufferSource);
}

export async function handle(req: Request, secret: string | undefined, store: Store): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  // No secret means nothing can be trusted. Razorpay retries, so a payment is not lost while this is being set up.
  if (!secret) {
    console.error("RAZORPAY_WEBHOOK_SECRET is not set");
    return reply(500, { error: "Not configured" });
  }

  // The signature covers the exact bytes sent, so check it before reading the message.
  const raw = new Uint8Array(await req.arrayBuffer());
  if (!(await signedByRazorpay(raw, req.headers.get("x-razorpay-signature") ?? "", secret))) {
    console.warn("Rejected a message without a valid Razorpay signature");
    return reply(401, { error: "Invalid signature" });
  }

  // From here on, a message that can never succeed gets a 200 so Razorpay does not keep resending it.
  const ignore = (why: string) => {
    console.warn("Ignored:", why);
    return reply(200, { status: "ignored" });
  };
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return ignore("not JSON");
  }
  if (body?.event !== "payment.captured" && body?.event !== "order.paid") return reply(200, { status: "ignored" });

  const payment = body.payload?.payment?.entity;
  if (!payment?.order_id || payment.status !== "captured") return ignore("no captured payment for an order");
  const bought = payment.currency === "INR" ? PRICES.get(payment.amount) : undefined;
  if (!bought) return ignore(`order ${payment.order_id}: the amount does not match a plan`);
  const userId = body.payload.order?.entity?.notes?.userId ?? payment.notes?.userId;
  if (typeof userId !== "string" || !USER_ID.test(userId)) return ignore(`order ${payment.order_id}: no user on the payment`);

  try {
    const now = await store.get(userId);
    // Razorpay reports one payment more than once (two events, plus retries). Count it once.
    if (now?.razorpay_order_id === payment.order_id) return reply(200, { status: "already recorded" });

    const expires = new Date(payment.created_at * 1000);
    expires.setUTCMonth(expires.getUTCMonth() + bought.months);
    const current = now?.status === "active" && now.expires_at ? new Date(now.expires_at) : null;
    await store.save({
      user_id: userId,
      plan_type: bought.plan,
      status: "active",
      expires_at: (current && current > expires ? current : expires).toISOString(), // never shorten a running plan
      razorpay_order_id: payment.order_id,
      updated_at: new Date().toISOString(),
    });
    return reply(200, { status: "success" });
  } catch (e) {
    console.error("Could not save the plan:", e instanceof Error ? e.message : e);
    return reply(500, { error: "Could not save the plan" }); // Razorpay will try again
  }
}
