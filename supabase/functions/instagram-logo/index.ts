// Supabase Edge Function: instagram-logo
// A company with no logo gets its own Instagram profile picture as the logo.
// Only a signed-in owner or admin of the company can ask, and only for the
// Instagram name saved on that company. The picture is copied to our own
// storage, so it keeps working when Instagram's link runs out.
// An uploaded logo is never replaced unless the person asks for it ("force").
import { createClient } from "npm:@supabase/supabase-js@2";
import { cleanHandle, findEmbedPicture, findPicture } from "./picture.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const AGENT = { "User-Agent": "LinkPreview/1.0 (bot)" };
const MAX = 1048576;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ message: "method not allowed" }, 405);
  try {
    const { data: auth } = await sb.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!auth?.user) return json({ message: "Please sign in again." }, 401);
    const input = await req.json().catch(() => ({}));
    const id = String(input?.workspace_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ message: "Company not found." }, 400);

    const { data: member } = await sb.from("enterprise_workspace_members").select("role")
      .eq("workspace_id", id).eq("user_id", auth.user.id).eq("status", "active").in("role", ["owner", "admin"]).limit(1);
    if (!member?.length) return json({ message: "Only owners and admins can change the logo." }, 403);

    const { data: ws } = await sb.from("enterprise_workspaces").select("instagram,logo_url").eq("id", id).single();
    const handle = cleanHandle(ws?.instagram), old: string | null = ws?.logo_url ?? null;
    if (!handle) return json({ logo_url: null, reason: "no_instagram" });
    const base = URL_ + "/storage/v1/object/public/company-logos/";
    if (old && !input.force && !old.startsWith(base + id + "/ig-")) return json({ logo_url: old, reason: "has_logo" });

    // The embed page first, then the normal link preview.
    let link: string | null = null;
    for (const [path, find] of [["embed/", findEmbedPicture], ["", findPicture]] as const) {
      try {
        const page = await fetch("https://www.instagram.com/" + handle + "/" + path, { headers: AGENT, signal: AbortSignal.timeout(10000) });
        const html = await page.text();
        link = page.ok ? find(html, handle) : null;
        console.log(path || "profile", link ? "picture found" : "no picture", page.status, new URL(page.url).pathname.startsWith("/accounts/") ? "login page" : "", html.length);
      } catch (e) {
        console.log(path || "profile", "no answer", (e as Error).message);
      }
      if (link) break;
    }
    if (!link) return json({ logo_url: null, reason: "not_found" });

    const pic = await fetch(link, { headers: AGENT, signal: AbortSignal.timeout(10000), redirect: "error" });
    const type = (pic.headers.get("content-type") ?? "").split(";")[0];
    if (!pic.ok || !["image/jpeg", "image/png"].includes(type)) { console.log("bad picture", pic.status, type); return json({ logo_url: null, reason: "not_found" }); }
    const bytes = new Uint8Array(await pic.arrayBuffer());
    if (!bytes.length || bytes.length > MAX) return json({ logo_url: null, reason: "not_found" });

    const name = id + "/ig-" + Date.now().toString(36) + (type === "image/png" ? ".png" : ".jpg");
    const up = await sb.storage.from("company-logos").upload(name, bytes, { contentType: type, cacheControl: "31536000" });
    if (up.error) throw up.error;

    // Only if nobody changed the logo while we were busy.
    let q = sb.from("enterprise_workspaces").update({ logo_url: base + name }).eq("id", id);
    q = old ? q.eq("logo_url", old) : q.is("logo_url", null);
    const { data: done, error } = await q.select("logo_url");
    if (error || !done?.length) { await sb.storage.from("company-logos").remove([name]); if (error) throw error; return json({ logo_url: null, reason: "changed" }); }
    if (old?.startsWith(base + id + "/")) await sb.storage.from("company-logos").remove([old.slice(base.length)]);
    return json({ logo_url: base + name });
  } catch (e) {
    console.error("instagram-logo", (e as Error).message);
    return json({ message: "Instagram did not answer. Please try again later." }, 502);
  }
});
