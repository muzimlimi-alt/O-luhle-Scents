// The admin sign-in page background, set in Settings → Store Identity.
// Stored as two public 'store' settings (the sign-in page reads them before
// anyone is logged in):
//   admin_login_bg_url  — uploaded image path, '' for the default backdrop
//   admin_login_bg_dim  — how much the photo is darkened under the form
// Shared by Login.jsx and the Settings preview so both darken identically.

export const LOGIN_BG_DIM_OPTIONS = [
  { value: 'light', label: 'Light', opacity: 0.35 },
  { value: 'medium', label: 'Medium (recommended)', opacity: 0.55 },
  { value: 'strong', label: 'Strong', opacity: 0.75 },
];

export const LOGIN_BG_DEFAULT_DIM = 'medium';

export function loginBgOpacity(dim) {
  const match = LOGIN_BG_DIM_OPTIONS.find((o) => o.value === dim)
    || LOGIN_BG_DIM_OPTIONS.find((o) => o.value === LOGIN_BG_DEFAULT_DIM);
  return match.opacity;
}

// Only an uploaded file on this site (/images/...) or an https address is
// used; anything else falls back to the default backdrop.
export function isUsableLoginBg(url) {
  return typeof url === 'string' && (/^\/(?!\/)/.test(url) || /^https:\/\//i.test(url));
}

// The background can be a still image or a short looping video; tell them
// apart by extension so the right element (img vs video) is rendered.
export function isVideoLoginBg(url) {
  return typeof url === 'string' && /\.(mp4|webm|mov)(\?|#|$)/i.test(url);
}
