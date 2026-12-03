/**
 * people.js — the names of the people who use items and place orders.
 *
 * Names are managed in Settings → User Management. When any names are set up,
 * the Consume page and the order submit screens ask "Who is this?" and that
 * name is what history and orders record (InventoryHistory.userId,
 * Order.createdBy). With no names set up, the signed-in account's email is
 * recorded as before.
 */

const Settings = require('../models/Settings');

async function listNames() {
  const settings = await Settings.getSettings();
  return (settings.people || [])
    .map(p => p.name)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

/**
 * Work out who to record for this request from req.body.personName.
 * Returns { name } or { error }.
 */
async function resolvePerson(req) {
  const fallback = req.session.user?.email || 'unknown';
  const names = await listNames();
  const picked = typeof req.body?.personName === 'string' ? req.body.personName.trim() : '';
  if (names.length === 0) return { name: picked || fallback };
  if (!picked) return { error: 'Please choose your name.' };
  const match = names.find(n => n.toLowerCase() === picked.toLowerCase());
  if (!match) return { error: `"${picked}" isn't in the names list. Add it in Settings first.` };
  return { name: match };
}

module.exports = { listNames, resolvePerson };
