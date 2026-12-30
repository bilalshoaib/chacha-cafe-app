import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  invoiceBusinessTypeForLines, itemMatchesBusiness, parseDealSplits, resolveCounter, resolveItemCounter, storedCounter,
} from '../lib/businessTypes.js'
import { counterName } from '../constants/businessTypes.js'

const two = [{ slug: 'cafe', name: 'Chacha Cafe' }, { slug: 'burger', name: 'Chacha Burger' }]
const own = [{ slug: 'north-bakery', name: 'North Bakery' }, { slug: 'juice-bar', name: 'Juice Bar' }]
const one = [{ slug: 'solo-coffee', name: 'Solo Coffee' }]
const partner = { slug: 'guest-kitchen', name: 'Guest Kitchen', partner: true }

test('an expense is filed under one of the café’s own counters', () => {
  assert.equal(resolveCounter('burger', two), 'burger')
  assert.equal(resolveCounter('Chacha Cafe', two), 'cafe')
  assert.equal(resolveCounter('juice-bar', own), 'juice-bar')
  assert.equal(resolveCounter('cafe', own), null)
  assert.equal(resolveCounter('guest-kitchen', [...own, partner]), null)
})

test('with one counter there is nothing to choose', () => {
  assert.equal(resolveCounter('cafe', one), 'solo-coffee')
  assert.equal(resolveCounter(undefined, [...one, partner]), 'solo-coffee')
  assert.equal(resolveCounter('anything', []), 'cafe')
})

test('counters are named as the café names them', () => {
  assert.equal(counterName('cafe', one), 'Solo Coffee')
  assert.equal(counterName('juice-bar', own), 'Juice Bar')
  assert.equal(counterName('combined', two), 'Chacha Cafe + Chacha Burger')
  assert.equal(counterName('cafe', own), null)
})

test('a café’s own counters work for items, deals and invoices', () => {
  assert.equal(itemMatchesBusiness({ businessType: 'juice-bar' }, 'juice-bar'), true)
  assert.equal(itemMatchesBusiness({ businessType: 'juice-bar' }, 'north-bakery'), false)
  assert.equal(resolveItemCounter('both', own), 'both')
  assert.equal(resolveItemCounter('cafe', own), null)
  assert.equal(resolveItemCounter(undefined, own, { category: 'pizza' }), 'north-bakery')
  assert.equal(storedCounter('cafe', own), 'north-bakery')
  assert.equal(storedCounter('cafe', one), 'solo-coffee')
  assert.equal(storedCounter('burger', two), 'burger')
  assert.equal(invoiceBusinessTypeForLines([{ lineBusinessType: 'juice-bar' }]), 'juice-bar')
  assert.equal(invoiceBusinessTypeForLines([{ lineBusinessType: 'juice-bar' }, { lineBusinessType: 'north-bakery' }]), 'combined')
})

test('a combined deal is split between the café’s own counters', () => {
  assert.deepEqual(parseDealSplits({ 'north-bakery': '600', 'juice-bar': '400' }, own, 1000).splits, { 'north-bakery': 600, 'juice-bar': 400 })
  assert.ok(parseDealSplits({ 'north-bakery': 600, 'juice-bar': 400 }, own, 900).error)
  assert.ok(parseDealSplits({ 'north-bakery': 1000 }, own, 1000).error)
})
