/**
 * usageStats.js — shared rules for what counts as usage and spend in the
 * inventory history. Used by the Analytics page and the item Details page so
 * both report the same numbers.
 *
 *   Usage: a negative quantity change of a consumption type.
 *   Spend: any negative quantity change, priced at the cost recorded on it.
 */

const CONSUMPTION_TYPES = ['quantity_consumed', 'quantity_change', 'item_used'];

function getSpend(record) {
  if (record.totalCost > 0) return record.totalCost;
  return Math.abs(record.quantityChange || 0) * (record.costPerUnit || 0);
}

function isConsumption(r) {
  return (r.quantityChange || 0) < 0 && CONSUMPTION_TYPES.includes(r.changeType);
}

function isSpend(r) {
  return (r.quantityChange || 0) < 0;
}

module.exports = { CONSUMPTION_TYPES, getSpend, isConsumption, isSpend };
