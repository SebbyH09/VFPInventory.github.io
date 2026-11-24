/**
 * pricing.js — the unit cost used when recording spend for an inventory item.
 *
 * Spend is counted when items are used, so every place that writes a usage
 * record should price it with unitCost() rather than reading item.cost
 * directly. Precedence:
 *   1. An attached prepaid delivery's unit price, while the prepaid term runs
 *   2. An approved vendor quote's price, until the quote expires
 *   3. The item's regular cost
 */

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function prepaidUnitPrice(item, at) {
  const p = item && item.activePrepaid;
  if (!p || !p.prepaidId || p.unitPrice == null) return null;
  const day = startOfDay(at);
  if (p.startDate && startOfDay(p.startDate) > day) return null;
  if (p.endDate && startOfDay(p.endDate) < day) return null;
  return p.unitPrice;
}

function quoteUnitPrice(item, at) {
  const q = item && item.activeQuote;
  if (!q || !q.quoteId || q.quotedPrice == null) return null;
  if (q.expirationDate && startOfDay(q.expirationDate) < startOfDay(at)) return null;
  return q.quotedPrice;
}

/**
 * Returns { cost, source } where source is 'prepaid', 'quote' or 'cost'.
 */
function unitCostDetail(item, at = new Date()) {
  const prepaid = prepaidUnitPrice(item, at);
  if (prepaid != null) return { cost: prepaid, source: 'prepaid' };
  const quote = quoteUnitPrice(item, at);
  if (quote != null) return { cost: quote, source: 'quote' };
  return { cost: (item && item.cost) || 0, source: 'cost' };
}

function unitCost(item, at = new Date()) {
  return unitCostDetail(item, at).cost;
}

module.exports = { unitCost, unitCostDetail };
