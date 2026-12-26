// Cloudflare Worker: attach per-company social previews to the existing GitHub Pages
// booking and ledger pages. Configure SUPABASE_URL and SUPABASE_ANON_KEY as Worker secrets.
// Routes: sakkhi.co.in/booking*, sakkhi.co.in/ledger*, sakkhi.co.in/enquiry/* and sakkhi.co.in/packages/* (also add www routes if used).
// /enquiry/<company> is each company's own enquiry link: the page is the static /enquiry/ form, served with a 200 and the company's name in the link preview.
// /packages/<company> works the same way for the company's packages.
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cleanName = value => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100);
const REF_RE = /^[a-zA-Z0-9_.\-~]{3,128}$/;
async function studioName(env, kind, ref) {
  if (!REF_RE.test(ref) || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return '';
  const fn = kind === 'booking' ? 'get_booking_portal' : 'get_ledger_portal';
  const response = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: {'content-type':'application/json', apikey:env.SUPABASE_ANON_KEY, authorization:'Bearer ' + env.SUPABASE_ANON_KEY},
    body: JSON.stringify({p_ref:ref}),
    signal: AbortSignal.timeout(3500)
  });
  if (!response.ok) return '';
  const data = await response.json();
  if (!data || typeof data !== 'object') return '';
  // The booking link is company-specific: studio is the selected company.
  // The ledger RPC's companyName identifies the client/company on that link.
  return cleanName(kind === 'booking' ? (data.studio || data.bizName || data.name) : (data.companyName || data.profile?.bizName));
}
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,38}[A-Za-z0-9]$/;
async function companyInfo(env, kind, key) {
  if (!SLUG_RE.test(key) || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  const response = await fetch(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + (kind === 'packages' ? 'enterprise_get_packages' : 'enterprise_get_public_form'), {
    method: 'POST',
    headers: {'content-type':'application/json', apikey:env.SUPABASE_ANON_KEY, authorization:'Bearer ' + env.SUPABASE_ANON_KEY},
    body: JSON.stringify({p_token:key}),
    signal: AbortSignal.timeout(3500)
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (!data || typeof data !== 'object') return null;
  const s = kind === 'packages' ? data.studio || {} : {name: data.studio, logo: data.logo};
  return {studio: cleanName(s.name), logo: /^https:\/\//.test(s.logo || '') ? String(s.logo).slice(0, 300) : ''};
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const enquiry = url.pathname.match(/^\/(enquiry|packages)\/([^\/.]+)\/?$/);
    if (enquiry && request.method === 'GET' && !/^index\.html?$/i.test(enquiry[2])) {
      const packs = enquiry[1] === 'packages';
      // The company's own link. Serve the static form page (it reads the company name from the address) with a proper preview.
      const page = await fetch(new Request(url.origin + '/' + enquiry[1] + '/', {headers: request.headers}));
      if (!page.ok) return page;
      let info = null;
      try { info = await companyInfo(env, enquiry[1], decodeURIComponent(enquiry[2])); } catch (_) { /* keep the plain page */ }
      const studio = info && info.studio;
      const title = packs ? (studio ? 'Packages by ' + studio : 'Photography packages') : studio ? 'Enquire with ' + studio : 'Send an enquiry';
      const description = packs ? 'See the packages and choose the one you like.' : studio ? 'Tell ' + studio + ' about your event in a few quick steps.' : 'Tell the studio about your event in a few quick steps.';
      const meta = ['<title>' + escapeHtml(title) + '</title>', '<meta name="description" content="' + escapeHtml(description) + '">', '<meta property="og:type" content="website">',
        '<meta property="og:title" content="' + escapeHtml(title) + '">', '<meta property="og:description" content="' + escapeHtml(description) + '">', '<meta property="og:url" content="' + escapeHtml(url.href) + '">']
        .concat(info && info.logo ? ['<meta property="og:image" content="' + escapeHtml(info.logo) + '">'] : [])
        .concat(['<meta name="twitter:card" content="summary">', '<meta name="twitter:title" content="' + escapeHtml(title) + '">', '<meta name="twitter:description" content="' + escapeHtml(description) + '">']).join('\n');
      const html = (await page.text()).replace(/<title[^>]*>[\s\S]*?<\/title>/i, '').replace(/<meta\s+(?:name|property)=["'](?:description|og:[^"']+|twitter:[^"']+)["'][^>]*>/gi, '').replace(/<\/head>/i, meta + '\n</head>');
      const headers = new Headers(page.headers);
      headers.delete('content-length'); headers.delete('content-encoding');
      headers.set('cache-control', 'public, max-age=0, s-maxage=120'); headers.set('content-type', 'text/html; charset=utf-8'); headers.set('x-robots-tag', 'noindex');
      return new Response(html, {status: 200, headers});
    }
    const kind = /^\/booking(?:\/|$)/.test(url.pathname) ? 'booking' : /^\/ledger(?:\/|$)/.test(url.pathname) ? 'ledger' : '';
    const original = await fetch(request);
    if (!kind || request.method !== 'GET' || !original.ok || !(original.headers.get('content-type') || '').includes('text/html')) return original;
    const ref = url.searchParams.get('ref') || '';
    let name = '';
    try { name = await studioName(env, kind, ref); } catch (_) { /* preserve original page on RPC failure */ }
    const type = kind === 'booking' ? 'Booking Link' : 'Client Ledger';
    const title = (name ? name + ' | ' : '') + type;
    const description = kind === 'booking'
      ? 'Submit your shoot booking request' + (name ? ' with ' + name : '') + '.'
      : 'View the secure client ledger' + (name ? ' for ' + name : '') + '.';
    const html = await original.text();
    const metadata = [
      '<title>' + escapeHtml(title) + '</title>',
      '<meta name="description" content="' + escapeHtml(description) + '">',
      '<meta property="og:type" content="website">',
      '<meta property="og:title" content="' + escapeHtml(title) + '">',
      '<meta property="og:description" content="' + escapeHtml(description) + '">',
      '<meta property="og:url" content="' + escapeHtml(url.href) + '">',
      '<meta name="twitter:card" content="summary">',
      '<meta name="twitter:title" content="' + escapeHtml(title) + '">',
      '<meta name="twitter:description" content="' + escapeHtml(description) + '">'
    ].join('\n');
    // Replace all static metadata so crawlers see only the company-specific version.
    const modified = html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, '')
      .replace(/<meta\s+(?:name|property)=["'](?:description|og:[^"']+|twitter:[^"']+)["'][^>]*>/gi, '')
      .replace(/<\/head>/i, metadata + '\n</head>');
    const headers = new Headers(original.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    headers.set('cache-control', 'public, max-age=0, s-maxage=300');
    headers.set('content-type', 'text/html; charset=utf-8');
    return new Response(modified, {status:original.status, statusText:original.statusText, headers});
  }
};
