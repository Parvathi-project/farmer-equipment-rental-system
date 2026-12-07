const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const db = require('../config/db');

// ---------- ADMIN LOGIN ----------
router.post('/login', (req, res) => {
    const { email, password } = req.body;
    if (email !== process.env.ADMIN_EMAIL || password !== process.env.ADMIN_PASSWORD) {
        return res.status(401).json({ error: 'Invalid admin credentials.' });
    }
    const token = jwt.sign({ role: 'admin', email: process.env.ADMIN_EMAIL }, process.env.JWT_SECRET, { expiresIn: '4h' });
    res.json({ token, admin: { email: process.env.ADMIN_EMAIL } });
});

function verifyAdmin(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'No token provided.' });
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded.role !== 'admin') {
            return res.status(403).json({ error: 'Admin access only.' });
        }
        req.admin = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token.' });
    }
}

// ---------- ALL FARMERS (with verified status) ----------
router.get('/farmers', verifyAdmin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT id, name, phone, email, district, taluk, village, created_at, is_verified
             FROM users WHERE user_type = 'farmer'
             ORDER BY created_at DESC`
        );
        res.json({ farmers: rows });
    } catch (err) {
        console.error('ADMIN FARMERS ERROR:', err);
        res.status(500).json({ error: 'Server error while fetching farmers.' });
    }
});

// ---------- ALL OWNERS (with verified status and their equipment) ----------
router.get('/owners', verifyAdmin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT u.id, u.name, u.phone, u.email, u.district, u.taluk, u.village, u.created_at,
                    u.is_verified,
                    (SELECT COUNT(*) FROM equipment e WHERE e.owner_id = u.id) AS equipment_count,
                    (SELECT GROUP_CONCAT(e.name SEPARATOR ', ') FROM equipment e WHERE e.owner_id = u.id) AS equipment_names
             FROM users u
             WHERE u.user_type = 'owner'
             ORDER BY u.created_at DESC`
        );
        res.json({ owners: rows });
    } catch (err) {
        console.error('ADMIN OWNERS ERROR:', err);
        res.status(500).json({ error: 'Server error while fetching owners.' });
    }
});

// ---------- ALL BOOKINGS: which equipment is rented, by whom, from whom ----------
router.get('/bookings', verifyAdmin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT r.id, r.status, r.requested_at, r.start_date, r.end_date, r.total_days,
                    e.name AS equipment_name, e.category, e.price_per_day,
                    f.name AS farmer_name, f.phone AS farmer_phone, f.email AS farmer_email,
                    f.is_verified AS farmer_verified,
                    o.name AS owner_name, o.phone AS owner_phone, o.email AS owner_email,
                    o.is_verified AS owner_verified
             FROM rental_requests r
             JOIN equipment e ON r.equipment_id = e.id
             JOIN users f ON r.farmer_id = f.id
             JOIN users o ON e.owner_id = o.id
             ORDER BY r.requested_at DESC`
        );
        res.json({ bookings: rows });
    } catch (err) {
        console.error('ADMIN BOOKINGS ERROR:', err);
        res.status(500).json({ error: 'Server error while fetching bookings.' });
    }
});

// =====================================================================
// EQUIPMENT CATEGORIES (managed by the admin)
// Owners see these in the "Select category" dropdown when adding equipment.
// =====================================================================

// ---------- LIST CATEGORIES (with how many equipment items use each) ----------
router.get('/categories', verifyAdmin, async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT c.id, c.name, c.created_at,
                    (SELECT COUNT(*) FROM equipment e WHERE e.category = c.name) AS equipment_count
             FROM categories c
             ORDER BY c.name ASC`
        );
        res.json({ categories: rows });
    } catch (err) {
        console.error('ADMIN CATEGORIES ERROR:', err);
        res.status(500).json({ error: 'Server error while fetching categories.' });
    }
});

// ---------- ADD A CATEGORY ----------
router.post('/categories', verifyAdmin, async (req, res) => {
    try {
        const name = String(req.body.name || '').trim().replace(/\s+/g, ' ');
        if (name.length < 2 || name.length > 100) {
            return res.status(400).json({ error: 'Category name must be 2 to 100 characters long.' });
        }
        const [result] = await db.query('INSERT INTO categories (name) VALUES (?)', [name]);
        res.status(201).json({
            message: 'Category added successfully.',
            category: { id: result.insertId, name: name }
        });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'This category already exists.' });
        }
        console.error('ADMIN ADD CATEGORY ERROR:', err);
        res.status(500).json({ error: 'Server error while adding category.' });
    }
});

// ---------- DELETE A CATEGORY (only if no equipment uses it) ----------
router.delete('/categories/:id', verifyAdmin, async (req, res) => {
    try {
        const [rows] = await db.query('SELECT name FROM categories WHERE id = ?', [req.params.id]);
        if (rows.length === 0) {
            return res.status(404).json({ error: 'Category not found.' });
        }
        const [used] = await db.query('SELECT COUNT(*) AS total FROM equipment WHERE category = ?', [rows[0].name]);
        if (used[0].total > 0) {
            return res.status(409).json({ error: 'This category is used by existing equipment and cannot be deleted.' });
        }
        await db.query('DELETE FROM categories WHERE id = ?', [req.params.id]);
        res.json({ message: 'Category deleted.' });
    } catch (err) {
        console.error('ADMIN DELETE CATEGORY ERROR:', err);
        res.status(500).json({ error: 'Server error while deleting category.' });
    }
});

module.exports = router;