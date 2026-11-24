/**
 * PrepaidDelivery.js — Mongoose Model
 *
 * A prepaid standing order: the lab pays a vendor up front and receives a
 * fixed quantity of an item every month between a start and end date.
 * Managed from the Quotes page. Each delivery that arrives can be logged so
 * the page can show how many of the prepaid months have been received.
 */

const mongoose = require('mongoose');

const DeliveryLogSchema = new mongoose.Schema({
  receivedAt: { type: Date, default: Date.now },
  quantity:   { type: Number, default: null },
  // Value of this delivery (shown on the Quotes page; spend is counted on usage)
  spend:      { type: Number, default: null },
  // InventoryHistory record written when the delivery was received
  // (null when the prepaid delivery isn't linked to an inventory item)
  historyId:  { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryHistory', default: null },
  loggedBy:   { type: String, default: null }
});

const PrepaidDeliverySchema = new mongoose.Schema({
  vendor:          { type: String, required: true, trim: true },
  item:            { type: String, required: true, trim: true },
  catalogNumber:   { type: String, default: null, trim: true },
  referenceNumber: { type: String, default: null, trim: true },  // PO / quote / contract #

  // Optional link to an existing inventory item
  inventoryItemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ListedInventoryItem',
    default: null
  },
  inventoryItemName: { type: String, default: null },

  quantityPerMonth: { type: Number, required: true, min: 0 },
  unit:             { type: String, default: null, trim: true },
  unitPrice:        { type: Number, default: null, min: 0 },
  // Total paid up front. If blank the page shows qty × price × months.
  amountPaid:       { type: Number, default: null, min: 0 },

  startDate:   { type: Date, required: true },
  endDate:     { type: Date, required: true },
  deliveryDay: { type: Number, default: null, min: 1, max: 31 },  // day of month it usually arrives

  notes: { type: String, default: null, trim: true },

  deliveries: [DeliveryLogSchema],

  createdBy: { type: String, default: null }
}, {
  timestamps: true
});

PrepaidDeliverySchema.index({ endDate: 1 });

// Number of monthly deliveries covered between start and end (inclusive).
PrepaidDeliverySchema.methods.totalMonths = function () {
  return countMonths(this.startDate, this.endDate);
};

function countMonths(start, end) {
  if (!start || !end) return 0;
  const s = new Date(start), e = new Date(end);
  const months = (e.getUTCFullYear() - s.getUTCFullYear()) * 12 + (e.getUTCMonth() - s.getUTCMonth()) + 1;
  return Math.max(0, months);
}

// Value of one monthly delivery: the total prepaid spread over the months,
// else qty × unit price, else qty × the linked inventory item's cost.
function monthlySpend(p, itemCost) {
  const months = countMonths(p.startDate, p.endDate);
  if (p.amountPaid != null && months > 0) return round2(p.amountPaid / months);
  if (p.unitPrice != null) return round2(p.unitPrice * (p.quantityPerMonth || 0));
  if (itemCost) return round2(itemCost * (p.quantityPerMonth || 0));
  return 0;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

// Price per unit: the unit price if entered, else the total prepaid spread
// over every unit delivered across the term.
function unitPrice(p) {
  if (p.unitPrice != null) return p.unitPrice;
  const units = countMonths(p.startDate, p.endDate) * (p.quantityPerMonth || 0);
  if (p.amountPaid != null && units > 0) return Math.round(p.amountPaid / units * 10000) / 10000;
  return null;
}

PrepaidDeliverySchema.statics.countMonths = countMonths;
PrepaidDeliverySchema.statics.unitPrice = unitPrice;
PrepaidDeliverySchema.statics.monthlySpend = monthlySpend;

module.exports = mongoose.model('PrepaidDelivery', PrepaidDeliverySchema);
