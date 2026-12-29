/* ============================================================
   TOCA — API Client
   Single source of truth for all backend communication.
   ============================================================ */

// ── Base URL ──────────────────────────────────────────────────────────────────
// Development: server runs on localhost:3000
// Production:  set window.API_BASE before loading this file, or update here.
const API_BASE = window.API_BASE || window.location.origin

// ── Auth token helpers ────────────────────────────────────────────────────────

export function getToken() {
  return localStorage.getItem('toca_token') || null
}

export function setToken(token) {
  localStorage.setItem('toca_token', token)
}

export function clearToken() {
  localStorage.removeItem('toca_token')
  localStorage.removeItem('toca_user')
}

export function getUser() {
  try { return JSON.parse(localStorage.getItem('toca_user')) } catch { return null }
}

export function setUser(user) {
  localStorage.setItem('toca_user', JSON.stringify(user))
}

// ── Core fetch wrapper ────────────────────────────────────────────────────────
// Automatically injects Authorization header when a token exists.
// Throws an Error with a `.status` property on non-2xx responses.

export async function apiFetch(path, options = {}) {
  const token = getToken()
  const headers = { ...options.headers }
  
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }
  
  if (token) headers['Authorization'] = `Bearer ${token}`

  try {
    const res = await fetch(`${API_BASE}${path}`, { ...options, headers })

    if (res.status === 401) {
      clearToken()
      // Only notify if not already on login page to avoid infinite loops
      if (!window.location.pathname.includes('login')) {
        dispatchMessage('error', 'Authentication Required', 'Please sign in to continue.')
      }
    }

    if (!res.ok) {
      let message = `Request failed (${res.status})`
      let detail = ''
      let code = ''
      try {
        const body = await res.json()
        message = body.error || body.message || message
        detail = body.detail || ''
        code = body.error || ''
      } catch (jsonErr) {}

      const err = new Error(message)
      err.status = res.status
      err.detail = detail
      err.code = code

      // Global Interception for 5xx and other critical errors
      if (res.status >= 500) {
        dispatchMessage('error', 'System Interruption', 'The server encountered an artisanal error. We are working to restore the scent.')
      } else if (res.status === 403 && code !== 'email_unverified') {
        // email_unverified is an expected, handled state (the account page
        // shows its own "confirm your email" prompt) — don't scare the user
        // with a generic access-denied toast.
        dispatchMessage('error', 'Access Restricted', 'You do not have the necessary permissions for this action.')
      } else if (res.status === 429) {
        dispatchMessage('warning', 'Rate Limited', 'Please take a moment to breathe before trying again.')
      }

      throw err
    }

    if (res.status === 204) return null
    return await res.json()
  } catch (err) {
    if (err.name === 'TypeError' && err.message === 'Failed to fetch') {
      dispatchMessage('error', 'Network Disruption', 'Unable to reach the server. Please check your internet connection.')
    }
    throw err
  }
}

function dispatchMessage(type, title, message) {
  window.dispatchEvent(new CustomEvent('toca_message', {
    detail: { type, title, message }
  }))
}

// ── Products ──────────────────────────────────────────────────────────────────

export function getProducts(params = {}) {
  const cleanParams = {}
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      cleanParams[k] = v
    }
  }
  const qs = new URLSearchParams(cleanParams).toString()
  return apiFetch(`/api/products${qs ? '?' + qs : ''}`)
}

export function getProduct(id) {
  return apiFetch(`/api/products/${id}`)
}

export function getCategories() {
  return apiFetch('/api/categories')
}

export function validateCart(items, currency = 'ZAR') {
  return apiFetch('/api/cart/validate', {
    method: 'POST',
    body: JSON.stringify({ items, currency })
  })
}

// ── Orders ────────────────────────────────────────────────────────────────────

export function createOrder(payload) {
  return apiFetch('/api/orders', { method: 'POST', body: JSON.stringify(payload) })
}

export function getOrder(id) {
  return apiFetch(`/api/orders/${id}`)
}

export function getShippingEstimate({ country = 'South Africa', province, postalCode, subtotal, weightGrams } = {}) {
  const params = { country, subtotal: String(subtotal || 0) }
  if (province)    params.province    = province
  if (postalCode)  params.postalCode  = postalCode
  if (weightGrams) params.weightGrams = String(weightGrams)
  const qs = new URLSearchParams(params).toString()
  return apiFetch(`/api/orders/shipping/estimate?${qs}`)
}

// Live coupon/tax/shipping preview shown in the checkout summary before payment.
// The preview endpoint uses the same shipping engine as order creation.
export function getOrderPreview(payload) {
  return apiFetch('/api/orders/preview', { method: 'POST', body: JSON.stringify(payload) })
}

// ── Manual EFT ────────────────────────────────────────────────────────────────

export function getEftBankDetails() {
  return apiFetch('/api/orders/eft/bank-details')
}

// { enabled, percentage } — whether checkout should offer a "pay a deposit
// now" option for Manual EFT, and what portion of the total is due upfront.
export function getEftDepositConfig() {
  return apiFetch('/api/orders/eft/deposit-config')
}

// Public, order-UUID-scoped — works for a guest checkout with no login,
// same trust model as getOrder() above. Logged-in customers should prefer
// uploadMyOrderProof() instead (ownership-checked via their account).
export function uploadEftProof(orderId, file) {
  const form = new FormData()
  form.append('proof', file)
  return apiFetch(`/api/orders/${orderId}/proof`, { method: 'POST', body: form })
}


// ── Auth ──────────────────────────────────────────────────────────────────────

export function logout() {
  clearToken()
}

// ── Customer account ──────────────────────────────────────────────────────────
// These hit the /api/customers/* routes. All these functions share the same
// generic getToken/setToken/getUser/setUser storage helpers, since a browser
// only ever holds one active session.

export async function registerCustomer({ name, email, password, phone }) {
  const data = await apiFetch('/api/customers/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password, phone }),
  })
  setToken(data.token)
  setUser(data.customer)
  await mergeGuestWishlistSafe(data.token)
  return data
}

export async function loginCustomer(email, password) {
  const data = await apiFetch('/api/customers/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  setToken(data.token)
  setUser(data.customer)
  await mergeGuestWishlistSafe(data.token)
  return data
}

// Merge any guest wishlist into the newly-signed-in customer's account.
// Lives in api.js (not app.js) so the auth pages, which only load this module,
// still trigger the merge on submit — before navigation away. Idempotent: if
// the merge call fails, the guest token is preserved so a later retry can
// recover it. On success the token is cleared so a subsequent sign-in doesn't
// "re-merge" an empty guest list.
async function mergeGuestWishlistSafe(token) {
  let guestToken = null
  try { guestToken = localStorage.getItem('toca_wishlist_guest') } catch {}
  if (!guestToken) return
  try {
    const res = await fetch(`${API_BASE}/api/wishlist/merge`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ guestToken }),
    })
    if (res.ok) {
      try { localStorage.removeItem('toca_wishlist_guest') } catch {}
    }
  } catch {
    // Network failure — keep the guest token so a later page can retry.
  }
}

export function forgotPassword(email) {
  return apiFetch('/api/customers/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
}

export function resetPassword(token, newPassword) {
  return apiFetch('/api/customers/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword }) })
}

export function verifyEmail(token) {
  return apiFetch('/api/customers/verify-email', { method: 'POST', body: JSON.stringify({ token }) })
}

export function resendVerification() {
  return apiFetch('/api/customers/resend-verification', { method: 'POST', body: JSON.stringify({}) })
}

// Fire-and-forget conversion-funnel analytics. Never throws, never blocks the
// UI, and carries no personal data — just an event type and optional placement.
export function trackEvent(type, meta) {
  try {
    const body = JSON.stringify({ type, meta })
    const url = `${API_BASE}/api/analytics/event`
    // sendBeacon survives page navigation (e.g. firing on a CTA that also
    // navigates); fall back to fetch with keepalive where it's unavailable.
    if (navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))
    } else {
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
    }
  } catch { /* analytics must never break the page */ }
}

export function changeMyPassword(currentPassword, newPassword) {
  return apiFetch('/api/customers/me/password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  })
}

export function requestEmailChange(newEmail, currentPassword) {
  return apiFetch('/api/customers/me/email-change', {
    method: 'POST',
    body: JSON.stringify({ newEmail, currentPassword }),
  })
}

export function cancelEmailChange() {
  return apiFetch('/api/customers/me/email-change', { method: 'DELETE' })
}

export function getMyProfile() {
  return apiFetch('/api/customers/me')
}

export function updateMyProfile(data) {
  return apiFetch('/api/customers/me', { method: 'PATCH', body: JSON.stringify(data) })
}

export function getMyAddresses() {
  return apiFetch('/api/customers/me/addresses')
}

export function createMyAddress(data) {
  return apiFetch('/api/customers/me/addresses', { method: 'POST', body: JSON.stringify(data) })
}

export function updateMyAddress(id, data) {
  return apiFetch(`/api/customers/me/addresses/${id}`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteMyAddress(id) {
  return apiFetch(`/api/customers/me/addresses/${id}`, { method: 'DELETE' })
}

export function getMyOrders() {
  return apiFetch('/api/customers/me/orders')
}

export function getMyOrder(id) {
  return apiFetch(`/api/customers/me/orders/${id}`)
}

// Ownership-checked equivalent of uploadEftProof() for a logged-in customer.
export function uploadMyOrderProof(orderId, file) {
  const form = new FormData()
  form.append('proof', file)
  return apiFetch(`/api/customers/me/orders/${orderId}/proof`, { method: 'POST', body: form })
}

// ── Privacy Centre (POPIA) ──────────────────────────────────────────────────

export function getMyConsent() {
  return apiFetch('/api/privacy/consent')
}

export function setMyConsent(purpose, granted) {
  return apiFetch('/api/privacy/consent', { method: 'POST', body: JSON.stringify({ purpose, granted }) })
}

export function exportMyData() {
  return apiFetch('/api/privacy/export')
}

export function getMyDataRequests() {
  return apiFetch('/api/privacy/requests')
}

export function createMyDataRequest(type, details, confirm) {
  return apiFetch('/api/privacy/requests', { method: 'POST', body: JSON.stringify({ type, details, confirm }) })
}

// ── Tracking ──────────────────────────────────────────────────────────────────

export function getTracking(number) {
  return apiFetch(`/api/tracking/${encodeURIComponent(number)}`)
}

// Look up a shipment by order number + email (for customers without their
// tracking number). POST so the email is never placed in a URL or history.
export function lookupTracking(orderNumber, email) {
  return apiFetch('/api/tracking/lookup', {
    method: 'POST',
    body: JSON.stringify({ orderNumber, email }),
  })
}

// ── Quotes ────────────────────────────────────────────────────────────────────

export function submitQuote(payload) {
  return apiFetch('/api/quotes', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}
