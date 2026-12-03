/**
 * people.js — the names of the people who use items and place orders.
 *
 * Names are managed in Settings → User Management. A name can be linked to a
 * login email; when that person signs in, their name is recorded for
 * everything they do (req.actor, set by attachActor below) and the name
 * dropdowns are skipped. Shared logins aren't linked: on those, the Consume
 * page and order submit screens ask "Your name" when names are set up.
 * With no name to use, the signed-in email is recorded.
 */

const Settings = require('../models/Settings');

function sortNames(a, b) {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

async function listNames() {
  const settings = await Settings.getSettings();
  return (settings.people || []).map(p => p.name).filter(Boolean).sort(sortNames);
}

// The name linked to a login email, or null
async function linkedNameFor(email) {
  if (!email) return null;
  const settings = await Settings.getSettings();
  const match = (settings.people || []).find(p => p.email && p.email.toLowerCase() === String(email).toLowerCase());
  return match ? match.name : null;
}

/**
 * Express middleware for signed-in requests: sets
 *   req.actor          who to record (linked name, else email)
 *   req.linkedName     the linked name, or null
 *   res.locals.linkedName / res.locals.actor for the views
 * Also repairs sessions created before login stored session.user.
 */
async function attachActor(req, res, next) {
  if (!req.session || !req.session.isLoggedIn) return next();
  if (!req.session.user && req.session.email) {
    req.session.user = { id: req.session.userId, email: req.session.email };
  }
  const email = req.session.user?.email || null;
  let linked = null;
  try {
    linked = await linkedNameFor(email);
  } catch (err) {
    console.error('[people] Could not look up linked name:', err.message);
  }
  req.linkedName = linked;
  req.actor = linked || email || 'unknown';
  res.locals.user = req.session.user || null;
  res.locals.linkedName = linked;
  res.locals.actor = req.actor;
  next();
}

/**
 * Who to record for a Consume / order submit, from req.body.personName.
 * A signed-in user with a linked name is always recorded under that name.
 * Returns { name } or { error }.
 */
async function resolvePerson(req) {
  if (req.linkedName) return { name: req.linkedName };
  const fallback = req.actor || req.session.user?.email || 'unknown';
  const names = await listNames();
  const picked = typeof req.body?.personName === 'string' ? req.body.personName.trim() : '';
  if (names.length === 0) return { name: picked || fallback };
  if (!picked) return { error: 'Please choose your name.' };
  const match = names.find(n => n.toLowerCase() === picked.toLowerCase());
  if (!match) return { error: `"${picked}" isn't in the names list. Add it in Settings first.` };
  return { name: match };
}

module.exports = { listNames, linkedNameFor, attachActor, resolvePerson };
