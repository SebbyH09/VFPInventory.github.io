/**
 * itemDetails.js — builds everything the item Details page shows: usage and
 * spend totals, monthly trends and a future outlook (days of stock left,
 * reorder timing, projected spend). Pure functions over plain objects so the
 * numbers can be checked without a database.
 */

const { getSpend, isConsumption, isSpend } = require('./usageStats');
const { unitCostDetail } = require('./pricing');

const DAY_MS = 1000 * 60 * 60 * 24;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function addDays(d, days) {
  return new Date(d.getTime() + days * DAY_MS);
}

function monthKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

/**
 * @param {object} p
 * @param {object} p.item         inventory item (plain object)
 * @param {object[]} p.history    the item's InventoryHistory records
 * @param {object[]} p.openOrders orders with status open/partial
 * @param {object[]} p.prepaid    prepaid deliveries linked to the item
 * @param {object} p.settings     global settings
 * @param {Function} p.countMonths PrepaidDelivery.countMonths
 * @param {Date} [p.now]
 */
function buildItemDetails({ item, history, openOrders, prepaid, settings, countMonths, now = new Date() }) {
  const itemId = String(item._id);
  const lookbackDays = (settings && settings.recommendationLookbackDays) || 90;
  const leadTimeDays = (settings && settings.leadTimeDays) || 14;

  const usageRecs = history.filter(isConsumption);
  const spendRecs = history.filter(isSpend);
  const since = (days) => addDays(now, -days);
  const within = (recs, days) => recs.filter(r => new Date(r.changeDate) >= since(days));
  const sumQty = (recs) => recs.reduce((s, r) => s + Math.abs(r.quantityChange || 0), 0);
  const sumSpend = (recs) => round2(recs.reduce((s, r) => s + getSpend(r), 0));

  const windows = [30, 90, 365].map(days => ({
    days,
    used: sumQty(within(usageRecs, days)),
    spend: sumSpend(within(spendRecs, days))
  }));

  // Last 12 calendar months, oldest first
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: monthKey(d), label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }), used: 0, spend: 0 });
  }
  const byKey = new Map(months.map(m => [m.key, m]));
  for (const r of usageRecs) {
    const m = byKey.get(monthKey(new Date(r.changeDate)));
    if (m) m.used += Math.abs(r.quantityChange || 0);
  }
  for (const r of spendRecs) {
    const m = byKey.get(monthKey(new Date(r.changeDate)));
    if (m) m.spend += getSpend(r);
  }
  months.forEach(m => { m.spend = round2(m.spend); });

  // Open orders: units still to arrive
  const incoming = [];
  for (const o of openOrders) {
    for (const oi of o.items || []) {
      if (String(oi.itemId) !== itemId) continue;
      const remaining = (oi.quantityOrdered || 0) - (oi.quantityReceived || 0);
      if (remaining > 0) {
        incoming.push({
          orderId: o._id, orderNumber: o.orderNumber, createdAt: o.createdAt,
          createdBy: o.createdBy, remaining, expectedDeliveryDate: o.expectedDeliveryDate
        });
      }
    }
  }
  const onOrder = incoming.reduce((s, x) => s + x.remaining, 0);

  // Prepaid deliveries still to come
  const prepaidRows = (prepaid || []).map(p => {
    const total = countMonths(p.startDate, p.endDate);
    const received = (p.deliveries || []).length;
    return {
      id: p._id, vendor: p.vendor, referenceNumber: p.referenceNumber,
      quantityPerMonth: p.quantityPerMonth, startDate: p.startDate, endDate: p.endDate,
      totalMonths: total, received, remainingMonths: Math.max(0, total - received)
    };
  });
  const prepaidActive = prepaidRows.filter(p => new Date(p.endDate) >= now && p.remainingMonths > 0);
  const prepaidMonthlyQty = prepaidActive.reduce((s, p) => s + (p.quantityPerMonth || 0), 0);

  // Outlook, based on average daily usage over the lookback window
  const current = item.currentquantity || 0;
  const min = item.minimumquantity || 0;
  const max = item.maximumquantity || 0;
  const usedInLookback = sumQty(within(usageRecs, lookbackDays));
  const avgDaily = usedInLookback / lookbackDays;
  const price = unitCostDetail(item, now);

  const outlook = {
    lookbackDays, leadTimeDays, avgDaily, onOrder, prepaidMonthlyQty,
    avgMonthly: avgDaily * 30,
    daysOfStock: null, stockoutDate: null,
    daysOfStockWithOrders: null,
    minDate: null, reorderBy: null, belowMin: min > 0 && current <= min,
    // Reorder now: even counting what's on order, stock is at/below minimum
    reorderNow: min > 0 && current + onOrder <= min,
    suggestedOrder: 0,
    projectedSpend30: round2(avgDaily * 30 * price.cost),
    projectedSpend90: round2(avgDaily * 90 * price.cost),
    nextCycleCount: null, cycleCountOverdue: false
  };
  if (avgDaily > 0) {
    outlook.daysOfStock = current / avgDaily;
    outlook.stockoutDate = addDays(now, outlook.daysOfStock);
    outlook.daysOfStockWithOrders = (current + onOrder) / avgDaily;
    if (min > 0 && current > min) {
      outlook.minDate = addDays(now, (current - min) / avgDaily);
    }
    // Reorder date counts stock already on order, less the lead time
    if (min > 0 && current + onOrder > min) {
      outlook.reorderBy = addDays(now, (current + onOrder - min) / avgDaily - leadTimeDays);
      if (outlook.reorderBy <= now) outlook.reorderNow = true;
    }
    // Enough to cover the lead time plus one ordering period above minimum
    const period = item.orderFrequencyPeriod || (settings && settings.defaultOrderFrequencyPeriod) || 30;
    const target = max > 0 ? max : Math.ceil(min + avgDaily * (leadTimeDays + period));
    outlook.suggestedOrder = Math.max(0, Math.ceil(target - current - onOrder));
  } else if (max > 0 && min > 0 && current <= min) {
    outlook.suggestedOrder = Math.max(0, max - current - onOrder);
  }
  if (item.useCycleCount !== false) {
    const interval = item.cycleCountInterval || 90;
    if (item.lastCycleCount) {
      outlook.nextCycleCount = addDays(new Date(item.lastCycleCount), interval);
      outlook.cycleCountOverdue = outlook.nextCycleCount <= now;
    } else {
      outlook.cycleCountOverdue = true;
    }
  }

  return {
    windows, months, incoming, onOrder, prepaid: prepaidRows, outlook, price,
    totals: {
      used: sumQty(usageRecs),
      spend: sumSpend(spendRecs),
      firstRecord: history.length ? history[history.length - 1].changeDate : null
    }
  };
}

module.exports = { buildItemDetails };
