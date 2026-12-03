/**
 * Quote.js — Mongoose Model
 *
 * Stores vendor quotes uploaded as a PDF or image. The file is kept so the
 * quote page can show a preview beside the entry form; the user then types in
 * the vendor, quote number and dates, and adds a line for each inventory item
 * the quote covers with the prices from the quote.
 *
 * Lifecycle:
 *   File uploaded
 *       ↓
 *   [status: pending_review]   ← waiting for the user to enter / link items
 *       ↓  (as line items get linked)
 *   [status: reviewed]         ← every line item is linked to an inventory item
 *
 * When a line item is approved and linked to an inventory item, that inventory
 * item's `activeQuote` field is updated so the current quote / price shows up
 * on the Inventory page.
 */

const mongoose = require('mongoose');

const QuoteLineItemSchema = new mongoose.Schema({
  lineNumber:    { type: Number, default: null },
  catalogNumber: { type: String, default: null },
  description:   { type: String, default: '' },
  quantity:      { type: Number, default: null },
  unit:          { type: String, default: null },

  // Price the vendor is quoting for this item
  quotedPrice:   { type: Number, default: null },
  // Original / list price if the quote shows one (for comparison)
  originalPrice: { type: Number, default: null },

  // Review workflow
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },

  // Inventory item this line was tied to when approved
  inventoryItemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ListedInventoryItem',
    default: null
  },
  inventoryItemName: { type: String, default: null }
});

const QuoteSchema = new mongoose.Schema({
  // ── Source ──
  source:   { type: String, default: 'pdf_upload' },
  fileName: { type: String, default: null },

  // ── The uploaded file, shown as a preview on the quote page ──
  // Not loaded unless asked for (.select('+fileData')).
  fileData: { type: Buffer, select: false },
  fileType: { type: String, default: null },   // application/pdf, image/png, …
  fileSize: { type: Number, default: null },

  // ── Header fields (entered by the user) ──
  vendor:         { type: String, default: null },
  quoteNumber:    { type: String, default: null },
  quoteDate:      { type: String, default: null },   // YYYY-MM-DD string
  expirationDate: { type: Date,   default: null },    // Date so we can query "expiring soon"

  // ── Line items ──
  lineItems: [QuoteLineItemSchema],

  // ── Workflow status ──
  status: {
    type: String,
    enum: ['pending_review', 'reviewed'],
    default: 'pending_review',
    index: true
  },

  uploadedBy: { type: String, default: null }
}, {
  timestamps: true
});

QuoteSchema.index({ expirationDate: 1 });

// Recompute overall status from the state of the line items.
QuoteSchema.methods.refreshStatus = function () {
  const items = this.lineItems || [];
  const allActioned = items.length > 0 &&
    items.every(li => li.approvalStatus === 'approved' || li.approvalStatus === 'rejected');
  this.status = allActioned ? 'reviewed' : 'pending_review';
  return this.status;
};

module.exports = mongoose.model('Quote', QuoteSchema);
