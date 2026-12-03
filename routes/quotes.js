/**
 * quotes.js — Express routes for vendor quotes
 *
 * Workflow:
 *   1. User uploads a vendor quote (PDF or image)    → POST /quotes/upload
 *      The file is stored with the quote; nothing is parsed from it.
 *   2. The quote page shows a preview of the file    → GET  /quotes/:id
 *      (served from GET /quotes/:id/file) beside the entry form, where the
 *      user types in the vendor, quote # and dates, and adds a line for each
 *      inventory item the quote covers with its price.
 *   3. Linking a line to an item stamps the item's `activeQuote` so the
 *      quote number / new price / original price show up on the Inventory page,
 *      usage is priced at the quoted price for spend (services/pricing.js), and
 *      the expiration date feeds the dashboard "expiring soon" alert.
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');

const Quote = require('../models/Quote');
const PrepaidDelivery = require('../models/PrepaidDelivery');
const inventory = require('../models/ListedInventoryItem');
const InventoryHistory = require('../models/InventoryHistory');
const requireAuth = require('../Middleware/auth');

// Quote upload — held in memory and stored on the Quote document. 12MB cap
// keeps the document under MongoDB's 16MB limit.
const MAX_UPLOAD_MB = 12;
const ACCEPTED_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ACCEPTED_TYPES.includes(file.mimetype) || /\.(pdf|png|jpe?g|webp)$/i.test(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error('Please upload a PDF or an image (PNG, JPG, WEBP).'), false);
    }
  }
});

// Work out the real file type from its first bytes, so only genuine PDFs and
// images are stored and served back.
function sniffType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.slice(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buf[0] === 0x89 && buf.slice(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// ─────────────────────────────────────────────
// LIST + UPLOAD PAGE
// ─────────────────────────────────────────────

router.get('/', requireAuth, async (req, res) => {
  const flash = req.session.quotesFlash || null;
  delete req.session.quotesFlash;
  await renderList(req, res, flash);
});

/**
 * Render the Quotes list page (uploaded quotes + prepaid monthly deliveries).
 */
async function renderList(req, res, message, status = 200) {
  try {
    const [quotes, prepaid, inventoryItems] = await Promise.all([
      Quote.find({}).sort({ createdAt: -1 }).limit(200).lean(),
      PrepaidDelivery.find({}).sort({ endDate: 1 }).lean(),
      inventory.find({ isActive: { $ne: false } }).select('item vendor catalog').sort({ item: 1 }).lean()
    ]);
    res.status(status).render('quotes', {
      user: req.session.user,
      quotes,
      prepaid,
      inventoryItems,
      countMonths: PrepaidDelivery.countMonths,
      unitPrice: PrepaidDelivery.unitPrice,
      message
    });
  } catch (err) {
    console.error('[quotes] List error:', err.message);
    res.status(500).render('quotes', {
      user: req.session.user,
      quotes: [],
      prepaid: [],
      inventoryItems: [],
      countMonths: PrepaidDelivery.countMonths,
      unitPrice: PrepaidDelivery.unitPrice,
      message: { type: 'error', text: 'Failed to load quotes.' }
    });
  }
}

// ─────────────────────────────────────────────
// UPLOAD A QUOTE (stored for preview; details are entered by hand)
// ─────────────────────────────────────────────

router.post('/upload', requireAuth, (req, res) => {
  upload.single('quoteFile')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const text = uploadErr.code === 'LIMIT_FILE_SIZE'
        ? `That file is over ${MAX_UPLOAD_MB} MB. Please upload a smaller copy.`
        : uploadErr.message;
      return renderList(req, res, { type: 'error', text });
    }

    try {
      if (!req.file) {
        return renderList(req, res, { type: 'error', text: 'Please choose a quote file to upload.' });
      }
      const fileType = sniffType(req.file.buffer);
      if (!fileType) {
        return renderList(req, res, { type: 'error', text: "That file doesn't look like a PDF or image. Please try a different file." });
      }

      const quote = await Quote.create({
        source:     'upload',
        fileName:   req.file.originalname,
        fileData:   req.file.buffer,
        fileType,
        fileSize:   req.file.size,
        status:     'pending_review',
        uploadedBy: req.session.user?.email || 'unknown'
      });

      // Straight to the quote page: preview on the right, fields to fill in.
      return res.redirect('/quotes/' + quote._id);
    } catch (err) {
      console.error('[quotes] Upload error:', err.message);
      return renderList(req, res, { type: 'error', text: 'Could not save that file. Please try again.' });
    }
  });
});

// ─────────────────────────────────────────────
// PREPAID MONTHLY DELIVERIES
// (registered before /:id so "prepaid" isn't treated as a quote id)
// ─────────────────────────────────────────────

/**
 * Validate + normalise the prepaid delivery form. Returns { data } or { error }.
 */
async function readPrepaidForm(body) {
  const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  const num = (v) => {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };
  const date = (v) => (str(v) ? new Date(str(v) + 'T00:00:00Z') : null);  // stored as UTC midnight

  const data = {
    vendor:           str(body.vendor),
    item:             str(body.item),
    catalogNumber:    str(body.catalogNumber),
    referenceNumber:  str(body.referenceNumber),
    quantityPerMonth: num(body.quantityPerMonth),
    unit:             str(body.unit),
    unitPrice:        num(body.unitPrice),
    amountPaid:       num(body.amountPaid),
    startDate:        date(body.startDate),
    endDate:          date(body.endDate),
    deliveryDay:      num(body.deliveryDay),
    notes:            str(body.notes),
    inventoryItemId:  null,
    inventoryItemName: null
  };

  if (!data.vendor) return { error: 'Vendor is required.' };
  if (!data.item && !str(body.inventoryItemId)) return { error: 'Item is required.' };
  if (data.quantityPerMonth === null || Number.isNaN(data.quantityPerMonth) || data.quantityPerMonth < 0) {
    return { error: 'Quantity per month must be a number of 0 or more.' };
  }
  for (const f of ['unitPrice', 'amountPaid']) {
    if (Number.isNaN(data[f]) || (data[f] !== null && data[f] < 0)) return { error: 'Prices must be positive numbers.' };
  }
  if (data.deliveryDay !== null &&
      (Number.isNaN(data.deliveryDay) || !Number.isInteger(data.deliveryDay) || data.deliveryDay < 1 || data.deliveryDay > 31)) {
    return { error: 'Delivery day must be a whole number from 1 to 31.' };
  }
  if (!data.startDate || isNaN(data.startDate) || !data.endDate || isNaN(data.endDate)) {
    return { error: 'Start and end dates are required.' };
  }
  if (data.endDate < data.startDate) return { error: 'End date must be on or after the start date.' };

  const invId = str(body.inventoryItemId);
  if (invId) {
    const item = await inventory.findById(invId).select('item').lean().catch(() => null);
    if (!item) return { error: 'Linked inventory item not found.' };
    data.inventoryItemId = item._id;
    data.inventoryItemName = item.item;
    if (!data.item) data.item = item.item;
  }

  return { data };
}

/**
 * Stamp the linked inventory item with this prepaid delivery's price, the way
 * approving a quote stamps activeQuote. While the term runs, usage of the item
 * is priced at this unit price for spend (see services/pricing.js).
 */
async function attachPrepaidToItem(prepaid, userId) {
  if (!prepaid.inventoryItemId) return;
  const item = await inventory.findById(prepaid.inventoryItemId);
  if (!item) return;
  const price = PrepaidDelivery.unitPrice(prepaid);
  const wasAttached = item.activePrepaid && String(item.activePrepaid.prepaidId) === String(prepaid._id);
  const oldPrice = wasAttached ? item.activePrepaid.unitPrice : undefined;
  item.activePrepaid = {
    prepaidId:       prepaid._id,
    vendor:          prepaid.vendor,
    referenceNumber: prepaid.referenceNumber,
    unitPrice:       price,
    startDate:       prepaid.startDate,
    endDate:         prepaid.endDate
  };
  await item.save();
  if (!wasAttached || oldPrice !== price) {
    await InventoryHistory.create({
      itemId: item._id,
      itemName: item.item,
      changeType: 'item_updated',
      notes: `Tied to prepaid delivery from ${prepaid.vendor}`
        + (prepaid.referenceNumber ? ` (ref ${prepaid.referenceNumber})` : '')
        + (price != null ? ` — $${price.toFixed(2)} per unit` : ''),
      userId: userId || 'unknown'
    });
  }
}

// Clear an item's activePrepaid if it still points at this prepaid delivery.
async function detachPrepaidFromItem(prepaidId, itemId) {
  const item = await inventory.findById(itemId);
  if (item && item.activePrepaid && String(item.activePrepaid.prepaidId) === String(prepaidId)) {
    item.activePrepaid = undefined;
    await item.save();
  }
}

function setFlash(req, type, text) {
  req.session.quotesFlash = { type, text };
}

// Add a prepaid delivery
router.post('/prepaid', requireAuth, async (req, res) => {
  try {
    const { data, error } = await readPrepaidForm(req.body);
    if (error) {
      setFlash(req, 'error', error);
      return res.redirect('/quotes#prepaid');
    }
    data.createdBy = req.session.user?.email || 'unknown';
    const created = await PrepaidDelivery.create(data);
    await attachPrepaidToItem(created, req.session.user?.email);
    setFlash(req, 'success', `Prepaid delivery for ${data.item} added.`);
  } catch (err) {
    console.error('[quotes] Prepaid create error:', err.message);
    setFlash(req, 'error', 'Failed to add prepaid delivery.');
  }
  res.redirect('/quotes#prepaid');
});

// Edit a prepaid delivery
router.post('/prepaid/:id', requireAuth, async (req, res) => {
  try {
    const prepaid = await PrepaidDelivery.findById(req.params.id);
    if (!prepaid) {
      setFlash(req, 'error', 'Prepaid delivery not found.');
      return res.redirect('/quotes#prepaid');
    }
    const { data, error } = await readPrepaidForm(req.body);
    if (error) {
      setFlash(req, 'error', error);
      return res.redirect('/quotes#prepaid');
    }
    const previousItemId = prepaid.inventoryItemId ? String(prepaid.inventoryItemId) : null;
    prepaid.set(data);
    await prepaid.save();
    if (previousItemId && previousItemId !== String(prepaid.inventoryItemId || '')) {
      await detachPrepaidFromItem(prepaid._id, previousItemId);
    }
    await attachPrepaidToItem(prepaid, req.session.user?.email);
    setFlash(req, 'success', `Prepaid delivery for ${prepaid.item} updated.`);
  } catch (err) {
    console.error('[quotes] Prepaid update error:', err.message);
    setFlash(req, 'error', 'Failed to update prepaid delivery.');
  }
  res.redirect('/quotes#prepaid');
});

// Log that this month's delivery arrived. If the prepaid delivery is linked to
// an inventory item, the monthly quantity is added to that item's stock and a
// history record is written. Spend isn't counted here: like any other stock,
// it's counted on the Analytics page when the items are used.
router.post('/prepaid/:id/received', requireAuth, async (req, res) => {
  try {
    const prepaid = await PrepaidDelivery.findById(req.params.id);
    if (!prepaid) return res.status(404).json({ message: 'Prepaid delivery not found.' });

    const months = PrepaidDelivery.countMonths(prepaid.startDate, prepaid.endDate);
    if (prepaid.deliveries.length >= months) {
      return res.status(400).json({ message: 'All prepaid months have already been received.' });
    }

    const userId = req.session.user?.email || 'unknown';
    const qty = prepaid.quantityPerMonth || 0;
    const invItem = prepaid.inventoryItemId ? await inventory.findById(prepaid.inventoryItemId) : null;
    const spend = PrepaidDelivery.monthlySpend(prepaid, invItem?.cost);
    const log = { receivedAt: new Date(), quantity: qty, spend, loggedBy: userId, historyId: null };

    let message = 'Delivery logged.';
    if (invItem) {
      const prevQty = invItem.currentquantity || 0;
      invItem.currentquantity = prevQty + qty;
      await invItem.save();

      const ref = prepaid.referenceNumber ? ` (ref ${prepaid.referenceNumber})` : '';
      const history = await InventoryHistory.create({
        itemId: invItem._id,
        itemName: invItem.item,
        changeType: 'prepaid_received',
        previousQuantity: prevQty,
        newQuantity: invItem.currentquantity,
        quantityChange: qty,
        costPerUnit: qty > 0 ? Math.round(spend / qty * 100) / 100 : 0,
        totalCost: spend,
        notes: `Received ${qty} unit(s) from prepaid delivery — ${prepaid.vendor}${ref}`,
        userId
      });
      log.historyId = history._id;
      message = `Delivery logged. ${invItem.item} is now at ${invItem.currentquantity}.`;
    } else if (prepaid.inventoryItemId) {
      message = 'Delivery logged, but the linked inventory item no longer exists, so no quantity was added.';
    } else {
      message = 'Delivery logged. Link this prepaid delivery to an inventory item to update its quantity.';
    }

    prepaid.deliveries.push(log);
    await prepaid.save();
    setFlash(req, 'success', message);  // shown after the page reloads
    res.json({ message, received: prepaid.deliveries.length });
  } catch (err) {
    console.error('[quotes] Prepaid log error:', err.message);
    res.status(500).json({ message: 'Failed to log delivery.' });
  }
});

// Undo the most recent logged delivery: takes the quantity back off the
// inventory item and removes the history record it created.
router.post('/prepaid/:id/undo-received', requireAuth, async (req, res) => {
  try {
    const prepaid = await PrepaidDelivery.findById(req.params.id);
    if (!prepaid) return res.status(404).json({ message: 'Prepaid delivery not found.' });
    const last = prepaid.deliveries.pop();
    if (!last) return res.status(400).json({ message: 'No deliveries to undo.' });

    if (last.historyId) {
      const history = await InventoryHistory.findByIdAndDelete(last.historyId);
      const invItem = history ? await inventory.findById(history.itemId) : null;
      if (invItem) {
        invItem.currentquantity = Math.max(0, (invItem.currentquantity || 0) - (history.quantityChange || 0));
        await invItem.save();
      }
    }

    await prepaid.save();
    res.json({ message: 'Last delivery removed.', received: prepaid.deliveries.length });
  } catch (err) {
    console.error('[quotes] Prepaid undo error:', err.message);
    res.status(500).json({ message: 'Failed to undo delivery.' });
  }
});

// Delete a prepaid delivery
router.delete('/prepaid/:id', requireAuth, async (req, res) => {
  try {
    const prepaid = await PrepaidDelivery.findByIdAndDelete(req.params.id);
    if (!prepaid) return res.status(404).json({ message: 'Prepaid delivery not found.' });
    if (prepaid.inventoryItemId) await detachPrepaidFromItem(prepaid._id, prepaid.inventoryItemId);
    res.json({ message: 'Prepaid delivery deleted.' });
  } catch (err) {
    console.error('[quotes] Prepaid delete error:', err.message);
    res.status(500).json({ message: 'Failed to delete prepaid delivery.' });
  }
});

// ─────────────────────────────────────────────
// REVIEW A SINGLE QUOTE
// ─────────────────────────────────────────────

router.get('/:id', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id).lean();
    if (!quote) return renderList(req, res, { type: 'error', text: 'Quote not found.' }, 404);

    // Inventory items offered in the "tie to item" dropdown.
    const inventoryItems = await inventory.find({ isActive: { $ne: false } })
      .select('item brand vendor catalog cost')
      .sort({ item: 1 })
      .lean();

    res.render('quoteDetail', {
      user: req.session.user,
      quote,
      inventoryItems
    });
  } catch (err) {
    console.error('[quotes] Detail error:', err.message);
    res.redirect('/quotes');
  }
});

// ─────────────────────────────────────────────
// EDIT QUOTE HEADER (vendor / number / dates)
// ─────────────────────────────────────────────

router.patch('/:id', requireAuth, async (req, res) => {
  try {
    const { vendor, quoteNumber, quoteDate, expirationDate } = req.body;
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    if (vendor !== undefined) quote.vendor = vendor;
    if (quoteNumber !== undefined) quote.quoteNumber = quoteNumber;
    if (quoteDate !== undefined) quote.quoteDate = quoteDate || null;
    if (expirationDate !== undefined) {
      quote.expirationDate = expirationDate ? new Date(expirationDate + 'T00:00:00') : null;
    }
    await quote.save();

    // Keep any linked inventory items' quote info in sync.
    await syncLinkedInventory(quote);

    res.json({ message: 'Quote updated.', quote });
  } catch (err) {
    console.error('[quotes] Update header error:', err.message);
    res.status(500).json({ message: 'Failed to update quote.' });
  }
});

// ─────────────────────────────────────────────
// THE UPLOADED FILE (for the preview pane)
// ─────────────────────────────────────────────

router.get('/:id/file', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id).select('+fileData fileType fileName').catch(() => null);
    if (!quote || !quote.fileData || !ACCEPTED_TYPES.includes(quote.fileType)) {
      return res.status(404).send('No file stored for this quote.');
    }
    // The browser's own PDF viewer renders this in the preview frame; the
    // app-wide CSP is for HTML pages and would stop the viewer loading.
    res.removeHeader('Content-Security-Policy');
    res.set({
      'Content-Type': quote.fileType,
      'Content-Disposition': `inline; filename="${String(quote.fileName || 'quote').replace(/[^\w.\- ]+/g, '_')}"`,
      'Cache-Control': 'private, max-age=3600'
    });
    res.send(quote.fileData);
  } catch (err) {
    console.error('[quotes] File error:', err.message);
    res.status(500).send('Could not load the file.');
  }
});

// ─────────────────────────────────────────────
// ADD A LINE ITEM (entered by hand, linked to an inventory item)
// ─────────────────────────────────────────────

router.post('/:id/lines', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    const { inventoryItemId, description, catalogNumber, quantity, unit, quotedPrice, originalPrice } = req.body;
    if (!inventoryItemId) return res.status(400).json({ message: 'Choose the inventory item this price is for.' });
    const item = await inventory.findById(inventoryItemId).catch(() => null);
    if (!item) return res.status(404).json({ message: 'Inventory item not found.' });

    const price = toPrice(quotedPrice);
    if (price === undefined || price === null) return res.status(400).json({ message: 'Enter the quoted price.' });
    const orig = toPrice(originalPrice);
    if (orig === undefined) return res.status(400).json({ message: 'Original price must be a number of 0 or more.' });
    const qty = quantity === undefined || quantity === '' ? null : Number(quantity);
    if (qty !== null && (!Number.isFinite(qty) || qty < 0)) return res.status(400).json({ message: 'Quantity must be a number of 0 or more.' });

    quote.lineItems.push({
      lineNumber:    quote.lineItems.length + 1,
      description:   (description || '').trim() || item.item,
      catalogNumber: (catalogNumber || '').trim() || item.catalog || null,
      quantity:      qty,
      unit:          (unit || '').trim() || null
    });
    const li = quote.lineItems[quote.lineItems.length - 1];
    await tieLineToItem(quote, li, item, { quotedPrice: price, originalPrice: orig }, req.session.user?.email);

    res.json({ message: `${item.item} linked at $${price.toFixed(2)}.`, quote });
  } catch (err) {
    console.error('[quotes] Add line error:', err.message);
    res.status(500).json({ message: 'Failed to add the item.' });
  }
});

// Remove a line item (unlinks the inventory item if this quote is its active one)
router.delete('/:id/line/:index', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });
    const li = quote.lineItems[req.params.index];
    if (!li) return res.status(404).json({ message: 'Line item not found.' });

    await clearInventoryLink(li, quote._id);
    quote.lineItems.splice(Number(req.params.index), 1);
    quote.lineItems.forEach((l, i) => { l.lineNumber = i + 1; });
    quote.refreshStatus();
    await quote.save();
    res.json({ message: 'Line removed.', quote });
  } catch (err) {
    console.error('[quotes] Remove line error:', err.message);
    res.status(500).json({ message: 'Failed to remove the line.' });
  }
});

// ─────────────────────────────────────────────
// EDIT A LINE ITEM
// ─────────────────────────────────────────────

router.patch('/:id/line/:index', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    const li = quote.lineItems[req.params.index];
    if (!li) return res.status(404).json({ message: 'Line item not found.' });

    const { description, catalogNumber, quantity, unit, quotedPrice, originalPrice } = req.body;
    if (description !== undefined) li.description = description;
    if (catalogNumber !== undefined) li.catalogNumber = catalogNumber || null;
    if (quantity !== undefined) li.quantity = quantity === '' ? null : Number(quantity);
    if (unit !== undefined) li.unit = unit || null;
    for (const [field, raw] of [['quotedPrice', quotedPrice], ['originalPrice', originalPrice]]) {
      if (raw === undefined) continue;
      const v = toPrice(raw);
      if (v === undefined) return res.status(400).json({ message: 'Prices must be numbers of 0 or more.' });
      li[field] = v;
    }

    await quote.save();

    // Linked line: keep the inventory item's quote price in step
    if (li.approvalStatus === 'approved' && li.inventoryItemId &&
        (quotedPrice !== undefined || originalPrice !== undefined)) {
      const item = await inventory.findById(li.inventoryItemId);
      if (item && item.activeQuote && String(item.activeQuote.quoteId) === String(quote._id)) {
        item.activeQuote.quotedPrice = li.quotedPrice;
        item.activeQuote.originalPrice = li.originalPrice;
        await item.save();
      }
    }
    res.json({ message: 'Line item updated.', lineItem: li });
  } catch (err) {
    console.error('[quotes] Update line error:', err.message);
    res.status(500).json({ message: 'Failed to update line item.' });
  }
});

// ─────────────────────────────────────────────
// APPROVE A LINE ITEM → tie it to an inventory item
// ─────────────────────────────────────────────

router.post('/:id/line/:index/approve', requireAuth, async (req, res) => {
  try {
    const { inventoryItemId, quotedPrice, originalPrice } = req.body;
    if (!inventoryItemId) {
      return res.status(400).json({ message: 'Choose an inventory item to tie this quote to.' });
    }

    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    const li = quote.lineItems[req.params.index];
    if (!li) return res.status(404).json({ message: 'Line item not found.' });

    const item = await inventory.findById(inventoryItemId);
    if (!item) return res.status(404).json({ message: 'Inventory item not found.' });

    // Prices: what was typed on the page, else what's already on the line.
    const newPrice = quotedPrice !== undefined && quotedPrice !== '' ? toPrice(quotedPrice) : li.quotedPrice;
    const origPrice = originalPrice !== undefined && originalPrice !== '' ? toPrice(originalPrice) : li.originalPrice;
    if (newPrice === undefined || origPrice === undefined) {
      return res.status(400).json({ message: 'Prices must be numbers of 0 or more.' });
    }
    if (!li.description) li.description = item.item;
    await tieLineToItem(quote, li, item, { quotedPrice: newPrice, originalPrice: origPrice }, req.session.user?.email);

    res.json({ message: 'Line item linked to inventory item.', quote });
  } catch (err) {
    console.error('[quotes] Approve error:', err.message);
    res.status(500).json({ message: 'Failed to approve line item.' });
  }
});

// ─────────────────────────────────────────────
// REJECT A LINE ITEM
// ─────────────────────────────────────────────

router.post('/:id/line/:index/reject', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    const li = quote.lineItems[req.params.index];
    if (!li) return res.status(404).json({ message: 'Line item not found.' });

    await clearInventoryLink(li, quote._id);
    li.approvalStatus    = 'rejected';
    li.inventoryItemId   = null;
    li.inventoryItemName = null;
    quote.refreshStatus();
    await quote.save();

    res.json({ message: 'Line item rejected.', quote });
  } catch (err) {
    console.error('[quotes] Reject error:', err.message);
    res.status(500).json({ message: 'Failed to reject line item.' });
  }
});

// ─────────────────────────────────────────────
// RESET A LINE ITEM back to pending
// ─────────────────────────────────────────────

router.post('/:id/line/:index/reset', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    const li = quote.lineItems[req.params.index];
    if (!li) return res.status(404).json({ message: 'Line item not found.' });

    await clearInventoryLink(li, quote._id);
    li.approvalStatus    = 'pending';
    li.inventoryItemId   = null;
    li.inventoryItemName = null;
    quote.refreshStatus();
    await quote.save();

    res.json({ message: 'Line item reset to pending.', quote });
  } catch (err) {
    console.error('[quotes] Reset error:', err.message);
    res.status(500).json({ message: 'Failed to reset line item.' });
  }
});

// ─────────────────────────────────────────────
// DELETE A QUOTE
// ─────────────────────────────────────────────

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const quote = await Quote.findById(req.params.id);
    if (!quote) return res.status(404).json({ message: 'Quote not found.' });

    // Detach any inventory items still pointing at this quote.
    for (const li of quote.lineItems) {
      await clearInventoryLink(li, quote._id);
    }
    await quote.deleteOne();

    res.json({ message: 'Quote deleted.' });
  } catch (err) {
    console.error('[quotes] Delete error:', err.message);
    res.status(500).json({ message: 'Failed to delete quote.' });
  }
});

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────

// Parse a price field: '' → null, invalid / negative → undefined.
function toPrice(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Link a line item to an inventory item and stamp the item's activeQuote, so
 * the quote shows on the Inventory page and its price is used for spend.
 * Original price defaults to the item's current cost for the comparison.
 */
async function tieLineToItem(quote, li, item, { quotedPrice, originalPrice }, userId) {
  const origPrice = originalPrice != null ? originalPrice : (item.cost || null);
  li.approvalStatus    = 'approved';
  li.inventoryItemId   = item._id;
  li.inventoryItemName = item.item;
  li.quotedPrice       = quotedPrice;
  li.originalPrice     = origPrice;
  quote.refreshStatus();
  await quote.save();

  item.activeQuote = {
    quoteId:        quote._id,
    quoteNumber:    quote.quoteNumber,
    vendor:         quote.vendor,
    quotedPrice:    quotedPrice,
    originalPrice:  origPrice,
    expirationDate: quote.expirationDate,
    approvedAt:     new Date()
  };
  await item.save();

  await InventoryHistory.create({
    itemId: item._id,
    itemName: item.item,
    changeType: 'item_updated',
    notes: `Tied to quote ${quote.quoteNumber || '(no #)'} from ${quote.vendor || 'vendor'}`
      + (quotedPrice != null ? ` — quoted $${Number(quotedPrice).toFixed(2)}` : ''),
    userId: userId || 'unknown'
  });
}

/**
 * Clear an inventory item's activeQuote if it currently points at the given
 * (about to be unlinked / deleted) line item's quote.
 */
async function clearInventoryLink(lineItem, quoteId) {
  if (!lineItem.inventoryItemId || lineItem.approvalStatus !== 'approved') return;
  const item = await inventory.findById(lineItem.inventoryItemId);
  if (!item || !item.activeQuote || !item.activeQuote.quoteId) return;
  // Only clear if this quote is the one currently stamped on the item.
  if (String(item.activeQuote.quoteId) !== String(quoteId)) return;
  item.activeQuote = undefined;
  await item.save();
}

/**
 * After a quote header edit, refresh the stamped info on every inventory item
 * tied to one of its approved line items.
 */
async function syncLinkedInventory(quote) {
  for (const li of quote.lineItems) {
    if (li.approvalStatus === 'approved' && li.inventoryItemId) {
      const item = await inventory.findById(li.inventoryItemId);
      if (item && item.activeQuote && String(item.activeQuote.quoteId) === String(quote._id)) {
        item.activeQuote.quoteNumber    = quote.quoteNumber;
        item.activeQuote.vendor         = quote.vendor;
        item.activeQuote.expirationDate = quote.expirationDate;
        await item.save();
      }
    }
  }
}

module.exports = router;
