// Behaviour tests for server/src/lib/currencyService.js.
//
// Phase-2 F2.1: product listings used to call `convertPrice` per variant,
// each issuing its own DB `currencyRate.findUnique`. For a 20-product page
// with ~3 variants each, a non-ZAR visitor fired up to 60 identical DB
// lookups. The new `loadRate(currency)` is called once per route and
// returns a `{ code, rate, convert }` triple with a pure JS `convert`.
//
// These tests prove the contract:
//   • loadRate('ZAR') returns the identity rate and NEVER queries the DB.
//   • loadRate('USD') issues exactly one `currencyRate.findUnique`.
//   • an unknown currency falls back to ZAR identity without throwing.
//   • rate.convert is deterministic and matches `amount * rate`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import prisma from '../src/lib/prisma.js'
import { loadRate, convertPrice } from '../src/lib/currencyService.js'

async function withStubbedFindUnique(stub, fn) {
  const original = prisma.currencyRate.findUnique
  let calls = 0
  prisma.currencyRate.findUnique = async (args) => {
    calls += 1
    return stub(args)
  }
  try {
    await fn(() => calls)
  } finally {
    prisma.currencyRate.findUnique = original
  }
}

test('loadRate(ZAR) returns an identity rate without touching the DB', async () => {
  await withStubbedFindUnique(() => null, async (calls) => {
    const rate = await loadRate('ZAR')
    assert.equal(rate.code, 'ZAR')
    assert.equal(rate.rate, 1)
    assert.equal(rate.convert(123.45), 123.45)
    assert.equal(calls(), 0, 'base currency must not hit the DB')
  })
})

test('loadRate(undefined/null/"") also avoids the DB', async () => {
  await withStubbedFindUnique(() => null, async (calls) => {
    assert.equal((await loadRate(undefined)).code, 'ZAR')
    assert.equal((await loadRate(null)).code, 'ZAR')
    assert.equal((await loadRate('')).code, 'ZAR')
    assert.equal(calls(), 0)
  })
})

test('loadRate(USD) issues exactly one DB query and returns a reusable convert()', async () => {
  await withStubbedFindUnique(
    ({ where }) => {
      if (where.code === 'USD') return { code: 'USD', rate: 0.054 }
      return null
    },
    async (calls) => {
      const rate = await loadRate('USD')
      assert.equal(rate.code, 'USD')
      assert.equal(rate.rate, 0.054)
      assert.equal(calls(), 1, 'exactly one currencyRate.findUnique')

      // Reuse it across 100 "variants" — still one query total.
      let total = 0
      for (let i = 0; i < 100; i++) total += rate.convert(500)
      assert.ok(Math.abs(total - 100 * 500 * 0.054) < 1e-9)
      assert.equal(calls(), 1, 'convert() is pure JS — does not hit the DB')
    },
  )
})

test('unknown currency falls back to ZAR identity (no throw, no cascade)', async () => {
  await withStubbedFindUnique(() => null, async (calls) => {
    const rate = await loadRate('XYZ')
    assert.equal(rate.code, 'ZAR', 'falls back to base')
    assert.equal(rate.rate, 1)
    assert.equal(rate.convert(99.5), 99.5)
    assert.equal(calls(), 1, 'the one failing lookup is the only query')
  })
})

test('convertPrice (legacy single-amount helper) still works', async () => {
  await withStubbedFindUnique(
    ({ where }) => (where.code === 'EUR' ? { code: 'EUR', rate: 0.049 } : null),
    async (calls) => {
      assert.equal(await convertPrice(1000, 'ZAR'), 1000, 'ZAR is identity')
      assert.equal(calls(), 0, 'ZAR path does not query')

      const eur = await convertPrice(1000, 'EUR')
      assert.equal(eur, 1000 * 0.049)
      assert.equal(calls(), 1)
    },
  )
})
