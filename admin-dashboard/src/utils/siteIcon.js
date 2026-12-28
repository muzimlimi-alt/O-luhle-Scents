// The store's favicon (Settings → Store identity → Favicon) is one setting
// for every tab. The server writes it into the storefront's pages and this
// dashboard's index.html as it sends them (server/src/lib/siteIcon.js);
// these helpers keep a tab that is already open in step with it.

// Same built-in default as the server and the storefront templates.
export const DEFAULT_SITE_ICON = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>✦</text></svg>";

const ICON_TYPES = {
  png: 'image/png',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
};

// Mirrors the server: only a path on this site or an http(s) URL counts as set.
function siteIconHref(raw) {
  const url = String(raw ?? '').trim();
  if (/^\/(?!\/)[^\s"'<>\\]*$/.test(url) || /^https?:\/\/[^\s"'<>\\]+$/i.test(url)) return url;
  return '';
}

// Point this tab's favicon at `url` (unset → the default).
export function applySiteIcon(url) {
  const href = siteIconHref(url) || DEFAULT_SITE_ICON;
  const ext = href.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  const type = href.startsWith('data:image/svg+xml') ? 'image/svg+xml' : ICON_TYPES[ext];

  const [link, ...extra] = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');
  extra.forEach((el) => el.remove());
  const icon = link || document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
  if (type) icon.type = type;
  else icon.removeAttribute('type');
  icon.href = href;
  icon.setAttribute('data-site-icon', '');
}

// A dashboard the API server didn't send (the Vite dev server) still has the
// default icon: read the setting once. A server-sent page already has it.
export async function syncSiteIcon(loadPublicSettings) {
  if (document.querySelector('link[rel="icon"][data-site-icon]')) return;
  try {
    const settings = await loadPublicSettings();
    applySiteIcon(settings?.site_favicon_url);
  } catch {
    // Keep the default icon.
  }
}
