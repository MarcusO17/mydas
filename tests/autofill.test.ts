import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MydasStore,
  cleanMerchant,
  getPayeeCompletions,
  groupMerchant,
  predictMerchantClassifier,
  shouldExcludeFromAutocomplete,
  stripAutocompleteNoise,
  trainMerchantClassifier,
} from '../packages/store/src/index.js';
import { MydasSdk } from '../packages/sdk/src/index.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mydas-autofill-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('3-tier autofill normalizer', () => {
  it('cleans and groups noisy merchant variants deterministically', () => {
    expect(cleanMerchant('GRAB* AUNTY Q #142')).toBe('grab aunty q');
    expect(groupMerchant('GRAB* AUNTY Q #142')).toBe('grab aunty q');
    expect(groupMerchant('GRAB-AUNTY Q #999')).toBe('grab aunty q');

    expect(cleanMerchant('PYMT inv 24534 AMZN')).toBe('payment amzn');
    expect(groupMerchant('PYMT inv 24534 AMZN')).toBe('payment amzn');

    expect(cleanMerchant('ACME TECH SDN BHD MALAYSIA 9921')).toBe('acme tech sdn bhd malaysia');
    expect(groupMerchant('ACME TECH SDN BHD MALAYSIA 9921')).toBe('acme tech');

    expect(cleanMerchant('ATM-WDL #8821 PENANG')).toBe('cash wdl penang');
    expect(groupMerchant('ATM-WDL #8821 PENANG')).toBe('cash wdl');
  });
});

describe('3-tier autofill lookup & rebuild', () => {
  it('handles exact match, median_delta_days, trigram early-exit, and <3 char FTS guard', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    // Record recurring Grab Aunty Q entries with noisy invoice/store IDs
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-10-01',
      payee: 'GRAB* AUNTY Q #101',
      tags: ['lunch'],
      postings: [
        { account: 'expenses:dining', amount: '16.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-16.00', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-10-08',
      payee: 'GRAB* AUNTY Q #202',
      tags: ['lunch', 'fav'],
      postings: [
        { account: 'expenses:food', amount: '20.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-20.00', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-10-15',
      payee: 'GRAB* AUNTY Q #303',
      tags: ['lunch', 'fav'],
      postings: [
        { account: 'expenses:food', amount: '18.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-18.00', currency: 'MYR' },
      ],
    });

    // Short 2-char merchant (must NOT crash FTS5 trigram)
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-10-16',
      payee: 'IQ',
      postings: [
        { account: 'expenses:other', amount: '10.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-10.00', currency: 'MYR' },
      ],
    });

    // Exact match returns confidence 0.99, latest category, tags, avg amount, and median 7 days
    const exact = sdk.suggestEntry({
      payee: 'GRAB* AUNTY Q #999',
      account: 'assets:checking',
    });
    expect(exact).not.toBeNull();
    expect(exact?.source).toBe('exact');
    expect(exact?.confidence).toBe(0.99);
    expect(exact?.category).toBe('expenses:food');
    expect(exact?.tags).toEqual(['lunch', 'fav']);
    expect(exact?.suggestedAmount).toBe('18.00');
    expect(exact?.medianDeltaDays).toBe(7);

    // Fuzzy trigram hit (minor typo, Dice >= 0.72)
    const fuzzy = sdk.suggestEntry({
      payee: 'GRAB AUNTY QU',
      account: 'assets:checking',
    });
    expect(fuzzy).not.toBeNull();
    expect(fuzzy?.source).toBe('trigram');
    expect(fuzzy!.confidence).toBeGreaterThanOrEqual(0.72);
    expect(fuzzy?.category).toBe('expenses:food');

    // < 3 char guard: single char returns null; 2-char unknown skips FTS5 cleanly
    expect(sdk.suggestEntry({ payee: 'a' })).toBeNull();
    const shortUnknown = sdk.suggestEntry({ payee: 'zz', account: 'assets:checking' });
    // Either null or classifier fallback, never throws an FTS5 error.
    if (shortUnknown) {
      expect(shortUnknown.source).toBe('classifier');
    }

    // Delete disposable SQLite index, reopen, rebuild from ledger.jsonl -> all 3 tables populated
    store.close();
    fs.unlinkSync(path.join(dataDir, 'index.sqlite'));

    const reopened = new MydasStore({ dataDir });
    reopened.rebuildIndex();
    const db = reopened.getDb();

    const groupCount = (db.prepare('SELECT COUNT(*) as c FROM merchant_groups').get() as { c: number }).c;
    const ftsCount = (db.prepare('SELECT COUNT(*) as c FROM merchant_fts').get() as { c: number }).c;
    const modelCount = (db.prepare('SELECT COUNT(*) as c FROM autofill_model').get() as { c: number }).c;

    expect(groupCount).toBe(2);
    expect(ftsCount).toBe(2);
    expect(modelCount).toBe(1);

    const afterRebuild = reopened.suggestEntry({
      payee: 'GRAB* AUNTY Q #404',
      account: 'assets:checking',
    });
    expect(afterRebuild?.source).toBe('exact');
    expect(afterRebuild?.category).toBe('expenses:food');

    reopened.close();
  });

  it('trains Tier 3 classifier and predicts unseen merchants from amount & day-of-month context', () => {
    const samples = [
      // Start-of-month huge rent payments
      { payee: 'Landlord Alpha', category: 'expenses:housing', amount: 1500, date: '2026-01-01', account: 'assets:checking' },
      { payee: 'Residence Beta', category: 'expenses:housing', amount: 1400, date: '2026-02-02', account: 'assets:checking' },
      { payee: 'Tower Gamma', category: 'expenses:housing', amount: 1600, date: '2026-03-03', account: 'assets:checking' },
      { payee: 'Suites Delta', category: 'expenses:housing', amount: 1450, date: '2026-04-01', account: 'assets:checking' },
      { payee: 'Condo Epsilon', category: 'expenses:housing', amount: 1550, date: '2026-05-04', account: 'assets:checking' },
      // Mid-month tiny coffee purchases
      { payee: 'Brew One', category: 'expenses:dining', amount: 8, date: '2026-01-12', account: 'assets:ewallet' },
      { payee: 'Roast Two', category: 'expenses:dining', amount: 11, date: '2026-02-15', account: 'assets:ewallet' },
      { payee: 'Cafe Three', category: 'expenses:dining', amount: 9, date: '2026-03-18', account: 'assets:ewallet' },
      { payee: 'Kopi Four', category: 'expenses:dining', amount: 10, date: '2026-04-14', account: 'assets:ewallet' },
      { payee: 'Espresso Five', category: 'expenses:dining', amount: 12, date: '2026-05-20', account: 'assets:ewallet' },
    ];

    const model = trainMerchantClassifier(samples);
    expect(model).not.toBeNull();

    const rentPred = predictMerchantClassifier(model, {
      payee: 'Brand New Apartment',
      amount: 1480,
      date: '2026-06-02',
      account: 'assets:checking',
    });
    expect(rentPred.length).toBeGreaterThanOrEqual(2);
    expect(rentPred[0].category).toBe('expenses:housing');
    expect(rentPred[0].confidence).toBeGreaterThan(rentPred[1].confidence);

    const coffeePred = predictMerchantClassifier(model, {
      payee: 'Unseen Corner Shop',
      amount: 9.5,
      date: '2026-06-16',
      account: 'assets:ewallet',
    });
    expect(coffeePred[0].category).toBe('expenses:dining');
    expect(coffeePred[0].confidence).toBeGreaterThan(coffeePred[1].confidence);
  });

  it('boosts unanimous whole-word/prefix trigram matches (e.g. FSM -> FSM VWRA)', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-07-05',
      payee: 'FSM VWRA',
      postings: [
        { account: 'savings:stock-portfolio', amount: '900.00', currency: 'MYR' },
        { account: 'assets:checking:main', amount: '-900.00', currency: 'MYR' },
      ],
    });

    const hit = sdk.suggestEntry({
      payee: 'FSM',
      account: 'assets:checking:main',
    });
    expect(hit).not.toBeNull();
    expect(hit?.source).toBe('trigram');
    expect(hit?.category).toBe('savings:stock-portfolio');
    expect(hit!.confidence).toBeGreaterThanOrEqual(0.85);
    expect(hit?.suggestedAmount).toBe('900.00');

    store.close();
  });
});

describe('getPayeeCompletions (Ghost Text + Frecency Dropdown)', () => {
  it('preserves casing, ranks prefix first, ignores voided/system rows', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);
    const rec = (date: string, payee: string, cat: string, amt: string, tags?: string[]) =>
      sdk.write({
        kind: 'record_transaction',
        effectiveDate: date,
        payee,
        tags,
        postings: [
          { account: cat, amount: amt, currency: 'MYR' },
          { account: 'assets:checking:main', amount: `-${amt}`, currency: 'MYR' },
        ],
      });

    sdk.write({
      kind: 'define_account',
      account: 'assets:checking:main',
      label: 'Main Checking',
      accountKind: 'checking',
      currency: 'MYR',
      openingBalance: '5000.00',
      openingBalanceDate: '2026-09-01',
    });
    rec('2026-10-01', 'zus coffee', 'expenses:dining-out', '11.00', ['coffee']);
    rec('2026-10-12', 'ZUS Coffee', 'expenses:dining-out', '14.00', ['coffee', 'work']);
    rec('2026-10-10', '99 Speedmart', 'expenses:groceries', '32.40');
    rec('2026-10-11', 'FSM VWRA', 'savings:stock-portfolio', '900.00');
    rec('2026-10-13', 'Izumi Ramen', 'expenses:dining-out', '28.00');
    const voided = rec('2026-10-14', 'Zul Mart', 'expenses:groceries', '50.00');
    sdk.write({
      kind: 'void_event',
      targetEventId: voided.id,
      effectiveDate: '2026-10-14',
    });

    const zu = sdk.completePayee('zu');
    expect(zu.map((h) => h.value)).toEqual(['ZUS Coffee', 'Izumi Ramen']);
    expect(zu[0].avgAmount).toBe(12.5);
    expect(zu[0].category).toBe('expenses:dining-out');
    expect(zu[0].account).toBe('assets:checking:main');
    expect(zu[0].tags).toEqual(['coffee', 'work']);

    const num = getPayeeCompletions(store.getDb(), '99');
    expect(num.map((h) => h.value)).toEqual(['99 Speedmart']);

    expect(sdk.completePayee('vwra').map((h) => h.value)).toEqual(['FSM VWRA']);
    expect(
      sdk.completePayee('').some((h) => h.value.toLowerCase() === 'opening balance'),
    ).toBe(false);

    store.close();
  });

  it('excludes junk memos and auto-consolidates variants with zero hardcoded brand aliases', () => {
    expect(shouldExcludeFromAutocomplete('45')).toBe(true);
    expect(shouldExcludeFromAutocomplete('Airbnb+Toll+Fuel+loadedfries+beers')).toBe(true);
    expect(
      shouldExcludeFromAutocomplete(
        'Accommodation (Airbnb), shopping (KK Mart), and food and drinks including Momo Paradise',
      ),
    ).toBe(true);
    expect(shouldExcludeFromAutocomplete('ZUS Coffee')).toBe(false);

    expect(stripAutocompleteNoise('Digi - papa and mom (Aug) (PAID!)')).toBe('Digi');
    expect(stripAutocompleteNoise('Chair 2/6')).toBe('Chair');
    expect(stripAutocompleteNoise('Zus with Shane')).toBe('Zus');

    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);
    const rec = (date: string, payee: string, cat: string, amt: string) =>
      sdk.write({
        kind: 'record_transaction',
        effectiveDate: date,
        payee,
        postings: [
          { account: cat, amount: amt, currency: 'MYR' },
          { account: 'assets:checking:main', amount: `-${amt}`, currency: 'MYR' },
        ],
      });

    // Standalone "Shopee" + variant "Shopee Mall" -> auto-folded into single "Shopee"
    rec('2026-10-01', 'Shopee', 'expenses:shopping', '47.00');
    rec('2026-10-05', 'Shopee Mall', 'expenses:shopping', '129.00');
    // Whitespace variant "Aunty Q" + "AuntyQ" -> auto-merged
    rec('2026-10-06', 'Aunty Q', 'expenses:dining', '16.00');
    rec('2026-10-07', 'AuntyQ', 'expenses:dining', '18.00');
    // Junk rows excluded from autocomplete
    rec('2026-10-08', '45', 'expenses:other', '45.00');
    rec('2026-10-09', 'Airbnb+Toll+Fuel+loadedfries+beers', 'expenses:travel', '400.00');
    // Stale payee (> 180 days old) excluded automatically
    rec('2026-01-10', 'Old One-Off Shop', 'expenses:shopping', '99.00');

    const shopee = sdk.completePayee('shop');
    expect(shopee).toHaveLength(1);
    expect(shopee[0].value).toBe('Shopee');
    expect(shopee[0].avgAmount).toBe(88);
    expect(shopee[0].confidence).toBeGreaterThan(0.8);

    const aunty = sdk.completePayee('aunty');
    expect(aunty).toHaveLength(1);
    expect(aunty[0].avgAmount).toBe(17);

    const all = sdk.completePayee('');
    expect(all.some((h) => h.value === '45')).toBe(false);
    expect(all.some((h) => h.value.includes('Airbnb+Toll'))).toBe(false);
    expect(all.some((h) => h.value.includes('Old One-Off'))).toBe(false);

    store.close();
  });
});
