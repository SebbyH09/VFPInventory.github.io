const express = require('express');
const router = express.Router();
const requireAuth = require('../Middleware/auth');
const Settings = require('../models/Settings');
const LoginInfo = require('../models/login');
const bcrypt = require('bcryptjs');

// GET settings page
router.get('/', requireAuth, async (req, res) => {
    try {
        const settings = await Settings.getSettings();
        const users = await LoginInfo.find({}).select('email createdAt').sort({ createdAt: -1 }).lean();
        res.render('settings', {
            settings: settings,
            users: users,
            user: req.session.user
        });
    } catch (error) {
        console.error('[settings] Load error:', error.message);
        res.render('settings', {
            settings: null,
            users: [],
            user: req.session.user,
            error: 'Failed to load settings'
        });
    }
});

// ===== Category Management =====

// POST - Add a new category
router.post('/categories', requireAuth, async (req, res) => {
    try {
        const { name, value } = req.body;
        if (!name || !value) {
            return res.status(400).json({ message: 'Category name and value are required' });
        }
        const settings = await Settings.getSettings();
        const exists = settings.categories.some(c => c.value === value);
        if (exists) {
            return res.status(400).json({ message: 'A category with that value already exists' });
        }
        settings.categories.push({ name, value });
        await settings.save();
        res.json({ message: 'Category added', categories: settings.categories });
    } catch (error) {
        res.status(500).json({ message: 'Error adding category' });
    }
});

// DELETE - Remove a category
router.delete('/categories/:value', requireAuth, async (req, res) => {
    try {
        const { value } = req.params;
        const settings = await Settings.getSettings();
        settings.categories = settings.categories.filter(c => c.value !== value);
        await settings.save();
        res.json({ message: 'Category removed', categories: settings.categories });
    } catch (error) {
        res.status(500).json({ message: 'Error removing category' });
    }
});

// ===== Timeframe Settings =====

// PATCH - Update timeframe settings
router.patch('/timeframes', requireAuth, async (req, res) => {
    try {
        const settings = await Settings.getSettings();
        const allowed = [
            'defaultCycleCountInterval',
            'defaultOrderFrequencyPeriod',
            'recommendationLookbackDays',
            'leadTimeDays',
            'lowStockAlertEnabled',
            'quoteExpiryAlertDays',
            'defaultMinQuantity',
            'defaultMaxQuantity'
        ];
        allowed.forEach(field => {
            if (req.body[field] !== undefined) {
                settings[field] = req.body[field];
            }
        });
        await settings.save();
        res.json({ message: 'Settings updated', settings });
    } catch (error) {
        res.status(500).json({ message: 'Error updating settings' });
    }
});

// ===== Names (people who use items / place orders) =====

// POST - Add a name
router.post('/people', requireAuth, async (req, res) => {
    try {
        const name = typeof req.body.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
        if (!name) return res.status(400).json({ message: 'Please enter a name' });
        if (name.length > 60) return res.status(400).json({ message: 'Names can be up to 60 characters' });
        const settings = await Settings.getSettings();
        if ((settings.people || []).some(p => p.name.toLowerCase() === name.toLowerCase())) {
            return res.status(400).json({ message: 'That name is already in the list' });
        }
        settings.people.push({ name });
        await settings.save();
        const added = settings.people[settings.people.length - 1];
        res.json({ message: 'Name added', person: { _id: added._id, name: added.name } });
    } catch (error) {
        res.status(500).json({ message: 'Error adding name' });
    }
});

// PATCH - Link a name to a login email (or unlink with an empty email)
router.patch('/people/:id', requireAuth, async (req, res) => {
    try {
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const settings = await Settings.getSettings();
        const person = settings.people.id(req.params.id);
        if (!person) return res.status(404).json({ message: 'Name not found' });
        if (email) {
            const account = await LoginInfo.findOne({ email }).select('_id').lean();
            if (!account) return res.status(400).json({ message: 'No user account has that email' });
            const taken = settings.people.find(p => p.email === email && String(p._id) !== req.params.id);
            if (taken) return res.status(400).json({ message: `${email} is already linked to ${taken.name}` });
        }
        person.email = email || null;
        await settings.save();
        res.json({ message: email ? `${person.name} linked to ${email}` : `${person.name} unlinked`, person });
    } catch (error) {
        res.status(500).json({ message: 'Error linking name' });
    }
});

// DELETE - Remove a name (past history and orders keep the name they recorded)
router.delete('/people/:id', requireAuth, async (req, res) => {
    try {
        const settings = await Settings.getSettings();
        const before = settings.people.length;
        settings.people = settings.people.filter(p => String(p._id) !== req.params.id);
        if (settings.people.length === before) return res.status(404).json({ message: 'Name not found' });
        await settings.save();
        res.json({ message: 'Name removed' });
    } catch (error) {
        res.status(500).json({ message: 'Error removing name' });
    }
});

// ===== User Management =====

// POST - Add a new user
router.post('/users', requireAuth, async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }
        if (password.length < 8) {
            return res.status(400).json({ message: 'Password must be at least 8 characters' });
        }
        const existing = await LoginInfo.findOne({ email: email.toLowerCase() });
        if (existing) {
            return res.status(400).json({ message: 'A user with that email already exists' });
        }
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = await LoginInfo.create({
            email: email.toLowerCase(),
            password: hashedPassword
        });
        res.json({
            message: 'User created',
            user: { email: newUser.email, createdAt: newUser.createdAt }
        });
    } catch (error) {
        res.status(500).json({ message: 'Error creating user' });
    }
});

// DELETE - Remove a user
router.delete('/users/:id', requireAuth, async (req, res) => {
    try {
        const { id } = req.params;
        // Prevent deleting yourself
        if (req.session.userId === id) {
            return res.status(400).json({ message: 'You cannot delete your own account' });
        }
        const deleted = await LoginInfo.findByIdAndDelete(id);
        if (!deleted) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json({ message: 'User removed' });
    } catch (error) {
        res.status(500).json({ message: 'Error removing user' });
    }
});

module.exports = router;
