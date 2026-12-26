// Finds the profile picture in the public pages Instagram gives for a profile. No network here, so it can be tested.
const NO_PICTURE = "44884218_345707102882519_2446069589734326272_n"; // Instagram's grey "no picture" person

const plain = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&");

// Only a picture kept on Instagram's own picture servers.
const safe = (link: unknown): string | null => {
  if (typeof link !== "string" || link.includes(NO_PICTURE)) return null;
  try {
    const u = new URL(link);
    return u.protocol === "https:" && /\.(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
};

export const cleanHandle = (v: unknown): string => (/^[\w.]{1,30}$/.test(String(v ?? "")) ? String(v).toLowerCase() : "");

export function findPicture(html: string, handle: string): string | null {
  const meta = (name: string) => {
    const m = html.match(new RegExp('<meta[^>]*property="og:' + name + '"[^>]*content="([^"]*)"', "i"));
    return m ? plain(m[1]) : "";
  };
  // The page must really be about this account, not a login or error page.
  if (!meta("title").toLowerCase().includes("(@" + handle.toLowerCase() + ")")) return null;
  return safe(meta("image"));
}

// Instagram's own embed page, made for showing a profile on other sites. It also lists
// pictures of people tagged in posts, so only the account it is about is read.
export function findEmbedPicture(html: string, handle: string): string | null {
  const m = html.match(/"contextJSON":("(?:[^"\\]|\\.)*")/);
  if (!m) return null;
  try {
    const c = JSON.parse(JSON.parse(m[1])).context;
    return String(c.username).toLowerCase() === handle.toLowerCase() ? safe(c.profile_pic_url) : null;
  } catch {
    return null;
  }
}
