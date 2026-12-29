import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import crypto from 'crypto'
import fs from 'fs'
import prisma from '../lib/prisma.js'
import { asciiFilename } from '../lib/uploadNames.js'
import { requireCustomer } from '../middleware/auth.js'
import { loginLimiter, registrationLimiter, passwordResetLimiter } from '../middleware/rateLimit.js'
import { sendPasswordResetEmail, sendEmailChangeConfirmation, sendEmailVerification } from '../utils/email.js'
import { uploadProofMiddleware } from '../lib/eftUpload.js'
import { uploadProof } from '../lib/eftPaymentService.js'

const router = Router()

function signCustomerToken(customer) {
  return jwt.sign(
    { id: customer.id, email: customer.email, type: 'customer' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '30d' }
  )
}

// Password reset tokens live in the DB column passwordResetToken. They go in
// hashed (SHA-256) so a DB dump or read-only breach can't be weaponised to take
// over accounts — only the raw token in the emailed link ever works, and that
// is fetched by hashing and matching. Same pattern as wishlist share tokens.
function hashResetToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

// Email-verification tokens reuse the reset-token pattern: a raw token in the
// emailed link, its SHA-256 hash stored in email_verify_token. The new columns
// are read/written via raw SQL because the Prisma client isn't regenerated for
// them yet (EPERM on Windows while the server holds the query engine) — exactly
// how passwordChangedAt / pendingEmail are already handled in this file.
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000

// Generate + persist a fresh verification token for a customer and email the
// link. Fire-and-forget on the send (a missing mailer is a no-op). Returns the
// raw token for callers/tests that want it; never logs it.
async function issueEmailVerification(customer) {
  const rawToken = crypto.randomBytes(32).toString('hex')
  const expires = new Date(Date.now() + EMAIL_VERIFY_TTL_MS)
  await prisma.$executeRaw`
    UPDATE customers
       SET email_verify_token = ${hashResetToken(rawToken)},
           email_verify_expires_at = ${expires}
     WHERE id = ${customer.id}::uuid`
  sendEmailVerification(customer, rawToken).catch(e =>
    console.error('[Customers] Verification email failed:', e.message))
  return rawToken
}

async function isEmailVerified(customerId) {
  const rows = await prisma.$queryRaw`
    SELECT email_verified_at FROM customers WHERE id = ${customerId}::uuid LIMIT 1`
  return !!rows?.[0]?.email_verified_at
}

// Email-change tokens use the same hashing + hashed-lookup pattern. Separate
// alias so a future tweak to one flow doesn't silently change the other.
const hashEmailChangeToken = hashResetToken

// Permissive but not strict email validation — mirrors what the HTML
// `type="email"` accepts, catches obvious mistakes (missing @ or domain)
// without rejecting valid but unusual addresses.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 150 && EMAIL_RE.test(value.trim())
}

// Clip to the schema's VARCHAR limits so a well-formed-but-huge payload can't
// hit a Prisma validation error that then surfaces as a 500. Also trims.
function sanitizeName(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, 100) : undefined
}
function sanitizePhone(value) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, 20) : undefined
}

// POST /api/customers/register — creates a new account, or attaches a
// password to an existing guest Customer row for the same email (so prior
// guest-checkout order history is automatically inherited on registration).
router.post('/register', registrationLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body
    if (!email || !password) return res.status(400).json({ error: 'email and password are required' })
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address' })
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })

    const normalizedEmail = email.toLowerCase().trim()
    const name = sanitizeName(req.body.name)
    const phone = sanitizePhone(req.body.phone)

    // Inside a transaction so a concurrent register with the same email can't
    // slip past the "already exists" check. On the DB unique-constraint race
    // we fall through to the Prisma error handler below and return 409.
    const passwordHash = await bcrypt.hash(password, 10)
    const customer = await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findUnique({ where: { email: normalizedEmail } })
      if (existing?.passwordHash) {
        // Thrown and caught below so we preserve the transactional semantics.
        const dup = new Error('An account with that email already exists')
        dup.status = 409
        throw dup
      }
      const created = existing
        ? await tx.customer.update({
            where: { id: existing.id },
            data: { passwordHash, name: existing.name || name, phone: existing.phone || phone },
          })
        : await tx.customer.create({
            data: { email: normalizedEmail, name, phone, passwordHash },
          })
      // passwordChangedAt is written via raw SQL because the Prisma client
      // hasn't been regenerated against the new column yet (EPERM on Windows
      // while the server is running). The column lives in the Customer row
      // we just wrote; a plain UPDATE lands it atomically inside this txn.
      await tx.$executeRaw`UPDATE customers SET password_changed_at = now() WHERE id = ${created.id}::uuid`
      return created
    })

    // New accounts start unverified. We email a confirmation link; order
    // history stays hidden until it's clicked (guest orders linked only by a
    // shared, unverified email must never be exposed to whoever registers it).
    await issueEmailVerification(customer)

    const token = signCustomerToken(customer)
    res.status(201).json({
      token,
      emailVerified: false,
      customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone },
    })
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: err.message })
    // P2002 = unique-constraint violation; the race-winner already took the
    // email in the microseconds between our check and insert. Same 409 surface.
    if (err.code === 'P2002') return res.status(409).json({ error: 'An account with that email already exists' })
    next(err)
  }
})

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body
    if (!email || !password) return res.status(400).json({ error: 'email and password are required' })

    const customer = await prisma.customer.findUnique({ where: { email: email.toLowerCase().trim() } })
    if (!customer?.passwordHash) return res.status(401).json({ error: 'Invalid email or password' })

    const valid = await bcrypt.compare(password, customer.passwordHash)
    if (!valid) return res.status(401).json({ error: 'Invalid email or password' })

    const token = signCustomerToken(customer)
    res.json({
      token,
      emailVerified: await isEmailVerified(customer.id),
      customer: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone },
    })
  } catch (err) { next(err) }
})

// POST /verify-email  — confirm ownership of the address via the emailed token.
// Public (the customer may click the link while logged out). Idempotent: a
// token that matches no live row returns a friendly already-verified/invalid
// message rather than an error, so a double-click doesn't look like a failure.
router.post('/verify-email', async (req, res, next) => {
  try {
    const { token } = req.body
    if (!token) return res.status(400).json({ error: 'token is required' })
    const rows = await prisma.$queryRaw`
      SELECT id, email_verified_at, email_verify_expires_at
      FROM customers WHERE email_verify_token = ${hashResetToken(token)} LIMIT 1`
    const row = rows?.[0]
    if (!row) {
      return res.json({ ok: true, alreadyVerified: true, message: 'This link is no longer valid. Your email may already be confirmed — try signing in.' })
    }
    if (row.email_verify_expires_at && new Date(row.email_verify_expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'expired', message: 'This confirmation link has expired. Please request a new one from your account.' })
    }
    await prisma.$executeRaw`
      UPDATE customers
         SET email_verified_at = COALESCE(email_verified_at, now()),
             email_verify_token = NULL,
             email_verify_expires_at = NULL
       WHERE id = ${row.id}::uuid`
    res.json({ ok: true, verified: true })
  } catch (err) { next(err) }
})

// POST /resend-verification  — logged-in customer asks for a fresh link.
router.post('/resend-verification', requireCustomer, passwordResetLimiter, async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({ where: { id: req.customerId } })
    if (!customer?.email) return res.status(404).json({ error: 'Account not found' })
    if (await isEmailVerified(customer.id)) return res.json({ ok: true, alreadyVerified: true })
    await issueEmailVerification(customer)
    res.json({ ok: true, sent: true })
  } catch (err) { next(err) }
})

router.post('/forgot-password', passwordResetLimiter, async (req, res, next) => {
  try {
    const { email } = req.body
    if (!email) return res.status(400).json({ error: 'email is required' })
    // Don't 400 on malformed email either — leaking "we can tell you entered
    // junk vs a real-looking email" is still enumeration-flavoured.
    if (!isValidEmail(email)) {
      return res.json({ message: 'If an account exists for that email, a reset link has been sent.' })
    }

    const customer = await prisma.customer.findUnique({ where: { email: email.toLowerCase().trim() } })
    // Always respond 200 regardless of whether the account exists — don't
    // let this endpoint be used to enumerate registered emails.
    if (customer?.passwordHash) {
      const rawToken = crypto.randomBytes(32).toString('hex')
      await prisma.customer.update({
        where: { id: customer.id },
        data: {
          // Store the hash; the raw token only exists in the emailed link.
          passwordResetToken: hashResetToken(rawToken),
          passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      })
      sendPasswordResetEmail(customer, rawToken).catch(e => console.error('[Customers] Password reset email failed:', e.message))
    }
    res.json({ message: 'If an account exists for that email, a reset link has been sent.' })
  } catch (err) { next(err) }
})

router.post('/reset-password', passwordResetLimiter, async (req, res, next) => {
  try {
    const { token, newPassword } = req.body
    if (!token || !newPassword) return res.status(400).json({ error: 'token and newPassword are required' })
    if (newPassword.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' })

    // Look up by hash of the presented token — matches whatever we stored in
    // forgot-password. Any pre-existing plaintext rows (from before this fix)
    // simply won't match and will expire naturally within the hour.
    const customer = await prisma.customer.findUnique({ where: { passwordResetToken: hashResetToken(token) } })
    if (!customer || !customer.passwordResetExpiresAt || customer.passwordResetExpiresAt < new Date()) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired' })
    }

    const passwordHash = await bcrypt.hash(newPassword, 10)
    await prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id: customer.id },
        data: { passwordHash, passwordResetToken: null, passwordResetExpiresAt: null },
      })
      // Invalidate any JWT issued before this moment — see auth middleware.
      await tx.$executeRaw`UPDATE customers SET password_changed_at = now() WHERE id = ${customer.id}::uuid`
    })
    res.json({ message: 'Password updated — you can now log in.' })
  } catch (err) { next(err) }
})

// POST /api/customers/me/password — change password while signed in.
// Requires the current password so a stolen JWT alone can't change it.
router.post('/me/password', requireCustomer, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'currentPassword and newPassword are required' })
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' })
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from your current password' })
    }

    const customer = await prisma.customer.findUnique({ where: { id: req.customerId } })
    if (!customer?.passwordHash) return res.status(404).json({ error: 'Account not found' })

    const valid = await bcrypt.compare(currentPassword, customer.passwordHash)
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' })

    const passwordHash = await bcrypt.hash(newPassword, 10)
    await prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id: customer.id },
        data: {
          passwordHash,
          // Invalidate any outstanding reset link once the password changes
          // through the account UI — otherwise an attacker who saw a leaked
          // reset email could still use it after the owner fixed things up.
          passwordResetToken: null,
          passwordResetExpiresAt: null,
        },
      })
      // Bump passwordChangedAt — older JWTs are rejected on the next hit.
      await tx.$executeRaw`UPDATE customers SET password_changed_at = now() WHERE id = ${customer.id}::uuid`
    })
    res.json({ message: 'Password updated' })
  } catch (err) { next(err) }
})

// POST /api/customers/me/email-change — request an email change while signed
// in. Verifies the current password (so a stolen JWT alone can't redirect the
// account), stashes the new address + a hashed one-hour token on the row,
// and emails the raw token to the NEW address. Confirming is a separate call
// below; nothing on the account changes until the owner clicks the link.
router.post('/me/email-change', requireCustomer, async (req, res, next) => {
  try {
    const { newEmail, currentPassword } = req.body
    if (!newEmail || !currentPassword) {
      return res.status(400).json({ error: 'newEmail and currentPassword are required' })
    }
    if (!isValidEmail(newEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address' })
    }
    const normalizedEmail = newEmail.toLowerCase().trim()

    const customer = await prisma.customer.findUnique({ where: { id: req.customerId } })
    if (!customer?.passwordHash) return res.status(404).json({ error: 'Account not found' })
    if (customer.email && customer.email.toLowerCase() === normalizedEmail) {
      return res.status(400).json({ error: 'That is already your current email' })
    }

    const valid = await bcrypt.compare(currentPassword, customer.passwordHash)
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' })

    // If another account already owns this email we don't confirm it one way
    // or the other — same response the "success" path gives — so this endpoint
    // can't be used to enumerate registered emails. The confirm step will
    // revalidate uniqueness, so even a race here lands cleanly.
    const existing = await prisma.customer.findUnique({ where: { email: normalizedEmail } })
    const sendable = !existing || existing.id === customer.id

    if (sendable) {
      const rawToken = crypto.randomBytes(32).toString('hex')
      const tokenHash = hashEmailChangeToken(rawToken)
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000)
      await prisma.$executeRaw`
        UPDATE customers
        SET pending_email = ${normalizedEmail},
            email_change_token = ${tokenHash},
            email_change_token_expires_at = ${expiresAt}
        WHERE id = ${customer.id}::uuid`
      sendEmailChangeConfirmation(normalizedEmail, rawToken).catch(e =>
        console.error('[Customers] Email-change confirmation failed:', e.message)
      )
    }

    res.json({ message: `We've sent a confirmation link to ${normalizedEmail}. Click it within the hour to finish the change.` })
  } catch (err) { next(err) }
})

// POST /api/customers/email-change/confirm — unauthenticated, consumes the
// token from the emailed link. On success: swaps email <- pending_email,
// clears the pending fields, and bumps password_changed_at so any
// outstanding JWT (which still carries the old email claim) is rejected by
// requireCustomer on its next hit — the user has to re-sign in with the
// new email, which proves inbox control a second time.
router.post('/email-change/confirm', passwordResetLimiter, async (req, res, next) => {
  try {
    const { token } = req.body
    if (!token) return res.status(400).json({ error: 'token is required' })

    const rows = await prisma.$queryRaw`
      SELECT id, pending_email, email_change_token_expires_at
      FROM customers
      WHERE email_change_token = ${hashEmailChangeToken(token)}
      LIMIT 1`
    const row = rows?.[0]
    if (!row || !row.pending_email || !row.email_change_token_expires_at
        || new Date(row.email_change_token_expires_at) < new Date()) {
      return res.status(400).json({ error: 'This confirmation link is invalid or has expired' })
    }

    try {
      await prisma.$executeRaw`
        UPDATE customers
        SET email = ${row.pending_email},
            pending_email = NULL,
            email_change_token = NULL,
            email_change_token_expires_at = NULL,
            password_changed_at = now()
        WHERE id = ${row.id}::uuid`
    } catch (err) {
      // 23505 = unique_violation on customers.email — another account took
      // that address between the request and confirm. Clear the pending
      // state so the user isn't stuck with a dangling request and ask them
      // to try a different address.
      if (err?.meta?.code === '23505' || /unique/i.test(String(err?.message))) {
        await prisma.$executeRaw`
          UPDATE customers
          SET pending_email = NULL, email_change_token = NULL, email_change_token_expires_at = NULL
          WHERE id = ${row.id}::uuid`
        return res.status(409).json({ error: 'That email is already in use by another account' })
      }
      throw err
    }
    res.json({ message: 'Email updated. Please sign in again with your new email.' })
  } catch (err) { next(err) }
})

router.get('/me', requireCustomer, async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({ where: { id: req.customerId } })
    if (!customer) return res.status(404).json({ error: 'Account not found' })
    // Surface pendingEmail (via raw SQL — Prisma client not yet regenerated
    // for the new columns) so the Profile tab can show the "unconfirmed —
    // check your inbox" state alongside the current email.
    const rows = await prisma.$queryRaw`
      SELECT pending_email, email_change_token_expires_at, email_verified_at
      FROM customers WHERE id = ${customer.id}::uuid LIMIT 1`
    const pending = rows?.[0]
    const now = Date.now()
    const pendingActive = pending?.pending_email
      && pending.email_change_token_expires_at
      && new Date(pending.email_change_token_expires_at).getTime() > now
    res.json({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      pendingEmail: pendingActive ? pending.pending_email : null,
      emailVerified: !!pending?.email_verified_at,
    })
  } catch (err) { next(err) }
})

// DELETE /api/customers/me/email-change — cancel a pending email change.
// Separate from the email-change POST so a quick "nevermind" doesn't need
// the password re-entered.
router.delete('/me/email-change', requireCustomer, async (req, res, next) => {
  try {
    await prisma.$executeRaw`
      UPDATE customers
      SET pending_email = NULL, email_change_token = NULL, email_change_token_expires_at = NULL
      WHERE id = ${req.customerId}::uuid`
    res.status(204).end()
  } catch (err) { next(err) }
})

router.patch('/me', requireCustomer, async (req, res, next) => {
  try {
    const name = req.body.name !== undefined ? sanitizeName(req.body.name) : undefined
    const phone = req.body.phone !== undefined ? sanitizePhone(req.body.phone) : undefined
    // We deliberately do NOT accept an email change here. Changing an email
    // in place without re-verifying the new address lets anyone with a stolen
    // JWT silently redirect the "forgot password" flow to themselves. Add a
    // dedicated verification endpoint when that journey is implemented.
    if (req.body.email !== undefined) {
      return res.status(400).json({ error: 'Email changes are not supported on this endpoint' })
    }
    const customer = await prisma.customer.update({
      where: { id: req.customerId },
      data: {
        ...(name !== undefined && { name }),
        ...(phone !== undefined && { phone }),
      },
    })
    res.json({ id: customer.id, name: customer.name, email: customer.email, phone: customer.phone })
  } catch (err) { next(err) }
})

// ── Addresses ─────────────────────────────────────────────────────────────────
router.get('/me/addresses', requireCustomer, async (req, res, next) => {
  try {
    const addresses = await prisma.address.findMany({ where: { customerId: req.customerId }, orderBy: { createdAt: 'desc' } })
    res.json(addresses)
  } catch (err) { next(err) }
})

// Addresses can carry an isDefault flag that checkout uses to prefill the
// delivery address. We need exactly one default per customer — otherwise
// checkout's prefill is undefined, and the UI badges "Default" on multiple
// cards. All writes that touch isDefault go through this helper, which
// unsets any other defaults in the same transaction.
async function setDefaultAddressAtomically(tx, { customerId, addressId }) {
  await tx.address.updateMany({
    where: { customerId, isDefault: true, NOT: { id: addressId } },
    data: { isDefault: false },
  })
}

router.post('/me/addresses', requireCustomer, async (req, res, next) => {
  try {
    const { street, city, province, postalCode, country, isDefault } = req.body
    if (!street || !city || !province || !postalCode) {
      return res.status(400).json({ error: 'street, city, province and postalCode are required' })
    }
    const existingCount = await prisma.address.count({ where: { customerId: req.customerId } })
    // Treat the first-ever address as default even if the caller didn't say so,
    // so new customers immediately have a usable delivery address at checkout.
    const wantsDefault = !!isDefault || existingCount === 0

    const address = await prisma.$transaction(async (tx) => {
      const created = await tx.address.create({
        data: {
          customerId: req.customerId,
          street: String(street).slice(0, 255),
          city: String(city).slice(0, 100),
          province: String(province).slice(0, 100),
          postalCode: String(postalCode).slice(0, 20),
          country: country ? String(country).slice(0, 100) : 'South Africa',
          isDefault: wantsDefault,
        },
      })
      if (wantsDefault) await setDefaultAddressAtomically(tx, { customerId: req.customerId, addressId: created.id })
      return created
    })
    res.status(201).json(address)
  } catch (err) { next(err) }
})

router.patch('/me/addresses/:id', requireCustomer, async (req, res, next) => {
  try {
    const existing = await prisma.address.findUnique({ where: { id: req.params.id } })
    if (!existing || existing.customerId !== req.customerId) return res.status(404).json({ error: 'Address not found' })

    const { street, city, province, postalCode, country, isDefault } = req.body
    const address = await prisma.$transaction(async (tx) => {
      const updated = await tx.address.update({
        where: { id: req.params.id },
        data: {
          ...(street !== undefined && { street: String(street).slice(0, 255) }),
          ...(city !== undefined && { city: String(city).slice(0, 100) }),
          ...(province !== undefined && { province: String(province).slice(0, 100) }),
          ...(postalCode !== undefined && { postalCode: String(postalCode).slice(0, 20) }),
          ...(country !== undefined && { country: String(country).slice(0, 100) }),
          ...(isDefault !== undefined && { isDefault: !!isDefault }),
        },
      })
      if (isDefault === true) await setDefaultAddressAtomically(tx, { customerId: req.customerId, addressId: updated.id })
      return updated
    })
    res.json(address)
  } catch (err) { next(err) }
})

router.delete('/me/addresses/:id', requireCustomer, async (req, res, next) => {
  try {
    const existing = await prisma.address.findUnique({ where: { id: req.params.id } })
    if (!existing || existing.customerId !== req.customerId) return res.status(404).json({ error: 'Address not found' })

    await prisma.$transaction(async (tx) => {
      await tx.address.delete({ where: { id: req.params.id } })
      // If we just removed the default, promote the newest remaining address
      // so the customer always has something to prefill checkout with.
      if (existing.isDefault) {
        const fallback = await tx.address.findFirst({
          where: { customerId: req.customerId },
          orderBy: { createdAt: 'desc' },
        })
        if (fallback) {
          await tx.address.update({ where: { id: fallback.id }, data: { isDefault: true } })
        }
      }
    })
    res.status(204).end()
  } catch (err) { next(err) }
})

// ── Order history ────────────────────────────────────────────────────────────
router.get('/me/orders', requireCustomer, async (req, res, next) => {
  try {
    // Gate on a verified email. Orders are linked to a Customer row by email —
    // including guest orders placed before this account existed — so showing
    // them to an unverified registrant would leak a stranger's order history
    // to anyone who registers their address. 403 until verified; the account
    // page turns this into a "confirm your email" prompt.
    if (!(await isEmailVerified(req.customerId))) {
      return res.status(403).json({ error: 'email_unverified', message: 'Please confirm your email address to view your order history.' })
    }
    const orders = await prisma.order.findMany({
      where: { customerId: req.customerId },
      orderBy: { createdAt: 'desc' },
      include: { items: { include: { variant: { select: { productId: true } } } }, payments: { select: { paymentMethod: true, eftVerificationStatus: true } } }
    })
    res.json(orders)
  } catch (err) { next(err) }
})

router.get('/me/orders/:id', requireCustomer, async (req, res, next) => {
  try {
    if (!(await isEmailVerified(req.customerId))) {
      return res.status(403).json({ error: 'email_unverified', message: 'Please confirm your email address to view your order history.' })
    }
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        items: { include: { variant: { include: { product: true } } } },
        shippingAddress: true,
        logisticsEvents: { orderBy: { createdAt: 'desc' } },
        payments: { include: { statusHistory: { orderBy: { createdAt: 'asc' } } } }
      }
    })
    if (!order || order.customerId !== req.customerId) return res.status(404).json({ error: 'Order not found' })
    res.json(order)
  } catch (err) { next(err) }
})

router.post('/me/orders/:id/proof', requireCustomer, uploadProofMiddleware, async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } })
    if (!order || order.customerId !== req.customerId) {
      if (fs.existsSync(req.file.path)) fs.unlink(req.file.path, () => {})
      return res.status(404).json({ error: 'Order not found' })
    }

    const updated = await uploadProof(req.params.id, {
      filePath: req.file.path,
      fileName: asciiFilename(req.file.originalname),
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      actorType: 'customer',
      actorId: req.customerId,
    })
    res.status(201).json({ eftVerificationStatus: updated.eftVerificationStatus })
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
})

// GET /api/customers/me/orders/:id/proof — customer's own proof, ownership-checked.
router.get('/me/orders/:id/proof', requireCustomer, async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { payments: { where: { paymentMethod: 'manual_eft' } } }
    })
    if (!order || order.customerId !== req.customerId) return res.status(404).json({ error: 'Order not found' })

    const payment = order.payments[0]
    if (!payment?.proofOfPaymentUrl || !fs.existsSync(payment.proofOfPaymentUrl)) {
      return res.status(404).json({ error: 'No proof of payment on file' })
    }

    res.setHeader('Content-Type', payment.proofMimeType || 'application/octet-stream')
    res.setHeader('Content-Disposition', `inline; filename="${payment.proofFileName || 'proof'}"`)
    fs.createReadStream(payment.proofOfPaymentUrl).pipe(res)
  } catch (err) { next(err) }
})

export default router
