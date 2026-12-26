// Finds the profile picture in the public preview Instagram gives for a profile link. No network here, so it can be tested.
const NO_PICTURE = "44884218_345707102882519_2446069589734326272_n"; // Instagram's grey "no picture" person

const plain = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&");

export const cleanHandle = (v: unknown): string => (/^[\w.]{1,30}$/.test(String(v ?? "")) ? String(v).toLowerCase() : "");

export function findPicture(html: string, handle: string): string | null {
  const meta = (name: string) => {
    const m = html.match(new RegExp('<meta[^>]*property="og:' + name + '"[^>]*content="([^"]*)"', "i"));
    return m ? plain(m[1]) : "";
  };
  // The page must really be about this account, not a login or error page.
  if (!meta("title").toLowerCase().includes("(@" + handle.toLowerCase() + ")")) return null;
  const link = meta("image");
  if (!link || link.includes(NO_PICTURE)) return null;
  try {
    const u = new URL(link);
    return u.protocol === "https:" && /\.(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}
