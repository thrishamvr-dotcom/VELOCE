import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtCurrency, computeBuckets, getStatsT, INCOME_STATS_I18N } from '../public/js/income.js';

test('fmtCurrency formats rupees with 2 decimals in Indian numbering', () => {
  assert.equal(fmtCurrency(3432), '₹3,432.00');
  assert.equal(fmtCurrency(0), '₹0.00');
  assert.equal(fmtCurrency(125000.5), '₹1,25,000.50');
});

test('getStatsT returns translations for all 10 languages', () => {
  const langs = ['en-IN', 'hi-IN', 'mr-IN', 'bn-IN', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'gu-IN', 'pa-IN'];
  for (const l of langs) {
    const t = getStatsT(l);
    assert.ok(t.title, `Title missing for ${l}`);
    assert.ok(t.daily, `Daily missing for ${l}`);
    assert.ok(t.weekly, `Weekly missing for ${l}`);
    assert.ok(t.monthly, `Monthly missing for ${l}`);
    assert.ok(t.totalRevenue, `TotalRevenue missing for ${l}`);
    assert.ok(t.ordersCompleted, `OrdersCompleted missing for ${l}`);
  }
});

test('computeBuckets calculates daily, weekly, monthly buckets correctly', () => {
  const now = new Date(2026, 10, 30); // 2026-11-30

  const entries = [
    { type: 'earning', amount: 120, platform: 'swiggy', category: 'order', day: '2026-11-30', deleted: false },
    { type: 'earning', amount: 250, platform: 'zomato', category: 'order', day: '2026-11-30', deleted: false },
    { type: 'expense', amount: 100, category: 'petrol', day: '2026-11-30', deleted: false },
    { type: 'earning', amount: 300, platform: 'rapido', category: 'ride', day: '2026-11-28', deleted: false },
    { type: 'earning', amount: 500, platform: 'swiggy', category: 'order', day: '2026-10-15', deleted: false },
    { type: 'earning', amount: 999, platform: 'swiggy', category: 'order', day: '2026-11-30', deleted: true }, // deleted, should be excluded
  ];

  // Daily
  const daily = computeBuckets('daily', entries, now);
  assert.equal(daily.length, 7);
  const todayBucket = daily[6];
  assert.equal(todayBucket.totalRevenue, 370);
  assert.equal(todayBucket.fuelExpenses, 100);
  assert.equal(todayBucket.netProfit, 270);
  assert.equal(todayBucket.ordersCompleted, 2);
  assert.equal(todayBucket.platforms.get('swiggy'), 120);
  assert.equal(todayBucket.platforms.get('zomato'), 250);

  // Weekly
  const weekly = computeBuckets('weekly', entries, now);
  assert.equal(weekly.length, 5);
  const curWeek = weekly[4];
  assert.equal(curWeek.totalRevenue, 670); // 370 on 11-30 + 300 on 11-28

  // Monthly
  const monthly = computeBuckets('monthly', entries, now);
  assert.equal(monthly.length, 5);
  const novBucket = monthly[4]; // 2026-11
  const octBucket = monthly[3]; // 2026-10
  assert.equal(novBucket.totalRevenue, 670);
  assert.equal(octBucket.totalRevenue, 500);
});
