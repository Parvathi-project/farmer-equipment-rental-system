const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');

// ---------- IMAGE UPLOAD SETUP ----------
// server.js serves  /uploads  from  backend/uploads
const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
    destination: function (req, file, cb) { cb(null, uploadDir); },
    filename: function (req, file, cb) {
        const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, Date.now() + '-' + safe);
    }
});
const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: function (req, file, cb) {
        if (/^image\//.test(file.mimetype)) cb(null, true);
        else cb(new Error('Only image files are allowed.'));
    }
});

// Reads which columns the equipment table really has, so the code
// works whether or not optional columns (status, operator_facility) exist.
let equipmentColumns = null;
async function getEquipmentColumns() {
    if (!equipmentColumns) {
        const [cols] = await db.query('SHOW COLUMNS FROM equipment');
        equipmentColumns = new Set(cols.map(function (c) { return c.Field; }));
    }
    return equipmentColumns;
}

// =====================================================================
// CATEGORIES (for the owner's "Select category" dropdown)
// GET /api/equipment/categories
// The list is managed by the admin (see adminRoutes.js).
// =====================================================================
router.get('/categories',  async (req, res) => {
    try {
        const [rows] = await db.query('SELECT id, name FROM categories ORDER BY name ASC');
        res.json({ categories: rows });
    } catch (err) {
        console.error('CATEGORIES ERROR:', err);
        res.status(500).json({ error: 'Server error while loading categories.' });
    }
});

// =====================================================================
// FARMER: BROWSE AVAILABLE EQUIPMENT   GET /api/equipment/browse
// Shows equipment that is available (rejected items, if any, are hidden)
// =====================================================================
router.get('/browse', verifyToken, async (req, res) => {
    try {
        const cols = await getEquipmentColumns();
        const statusFilter = cols.has('status') ? " AND (e.status IS NULL OR e.status <> 'rejected')" : '';

        const [rows] = await db.query(
            `SELECT e.*, u.name AS owner_name, u.village, u.taluk
             FROM equipment e
             JOIN users u ON e.owner_id = u.id
             WHERE e.availability = 'Available'${statusFilter}
             ORDER BY e.id DESC`
        );
        // The exact location is private: it is only shown after the owner approves a request
        rows.forEach(function (r) { delete r.latitude; delete r.longitude; });

        res.json({ equipment: rows });
    } catch (err) {
        console.error('BROWSE ERROR:', err);
        res.status(500).json({ error: 'Server error while loading equipment.' });
    }
});

// =====================================================================
// PROFILE (farmer and owner)   GET / PUT /api/equipment/my-profile
// =====================================================================
router.get('/my-profile', verifyToken, async (req, res) => {
    try {
        const [rows] = await db.query(
            'SELECT name, phone, email, district, taluk, village, user_type, is_verified FROM users WHERE id = ?',
            [req.user.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

        const u = rows[0];
        res.json({
            name: u.name,
            phone: u.phone,
            email: u.email,
            district: u.district,
            taluk: u.taluk,
            village: u.village,
            user_type: u.user_type,
            isVerified: !!u.is_verified
        });
    } catch (err) {
        console.error('PROFILE ERROR:', err);
        res.status(500).json({ error: 'Server error while loading profile.' });
    }
});

router.put('/my-profile', verifyToken, async (req, res) => {
    try {
        const { name, phone, district, taluk, village } = req.body;
        if (!name || !phone) {
            return res.status(400).json({ error: 'Name and phone are required.' });
        }
        await db.query(
            'UPDATE users SET name = ?, phone = ?, district = ?, taluk = ?, village = ? WHERE id = ?',
            [name, phone, district || null, taluk || null, village || null, req.user.id]
        );
        res.json({ message: 'Profile updated.' });
    } catch (err) {
        console.error('PROFILE UPDATE ERROR:', err);
        res.status(500).json({ error: 'Server error while updating profile.' });
    }
});

// =====================================================================
// OWNER: LIST MY EQUIPMENT + STATS   GET /api/equipment/my-equipment
// =====================================================================
router.get('/my-equipment', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can view this.' });
        }
        const [rows] = await db.query(
            'SELECT * FROM equipment WHERE owner_id = ? ORDER BY id DESC',
            [req.user.id]
        );

        const live = rows.filter(function (r) { return !r.status || r.status === 'approved'; });
        const available = live.filter(function (r) { return r.availability === 'Available'; }).length;

        res.json({
            equipment: rows,
            stats: { total: rows.length, available: available, unavailable: rows.length - available }
        });
    } catch (err) {
        console.error('MY-EQUIPMENT ERROR:', err);
        res.status(500).json({ error: 'Server error while loading your equipment.' });
    }
});

// =====================================================================
// OWNER: ADD EQUIPMENT   POST /api/equipment/add
// form fields: name, category, price_per_day, latitude, longitude, image
// - category must be one of the categories added by the admin
// - price_per_day cannot be negative (0 is the minimum)
// - availability and operator facility are no longer sent from the form:
//   new equipment starts as "Available" (the owner can switch it later
//   with the toggle button on the equipment card) and the database default
//   is used for operator facility.
// New equipment is visible to farmers straight away (no admin approval needed).
// =====================================================================
router.post('/add', verifyToken, function (req, res) {
    upload.single('image')(req, res, async function (uploadErr) {
        if (uploadErr) {
            console.error('UPLOAD ERROR:', uploadErr.message);
            return res.status(400).json({ error: uploadErr.message });
        }
        try {
            if (req.user.user_type !== 'owner') {
                return res.status(403).json({ error: 'Only owners can add equipment.' });
            }

            // Owners must verify their email with the OTP code before listing equipment
            const [ownerRows] = await db.query('SELECT is_verified FROM users WHERE id = ?', [req.user.id]);
            if (ownerRows.length === 0 || !ownerRows[0].is_verified) {
                return res.status(403).json({ error: 'Please verify your email with the OTP code before adding equipment.' });
            }

            const { name, category, price_per_day, latitude, longitude } = req.body;
            const cleanName = (name || '').trim();
            const cleanCategory = (category || '').trim();
            const priceText = price_per_day === undefined || price_per_day === null ? '' : String(price_per_day).trim();

            if (!cleanName || !cleanCategory || priceText === '') {
                return res.status(400).json({ error: 'Name, category and price per day are required.' });
            }

            // Price must be a number that is 0 or more (negative prices are rejected)
            const price = Number(priceText);
            if (!Number.isFinite(price)) {
                return res.status(400).json({ error: 'Rental price must be a valid number.' });
            }
            if (price < 0) {
                return res.status(400).json({ error: 'Rental price cannot be negative.' });
            }
            if (price > 99999999.99) {
                return res.status(400).json({ error: 'Rental price is too large.' });
            }

            // Category must exist in the admin-managed list
            const [catRows] = await db.query('SELECT name FROM categories WHERE name = ?', [cleanCategory]);
            if (catRows.length === 0) {
                return res.status(400).json({ error: 'Please select a valid category.' });
            }

            const lat = latitude ? parseFloat(latitude) : null;
            const lng = longitude ? parseFloat(longitude) : null;

            const cols = await getEquipmentColumns();
            const values = {
                owner_id: req.user.id,
                name: cleanName,
                category: catRows[0].name,
                price_per_day: price,
                availability: 'Available',
                image_path: req.file ? '/uploads/' + req.file.filename : null,
                latitude: Number.isFinite(lat) ? lat : null,
                longitude: Number.isFinite(lng) ? lng : null,
                status: 'approved'
            };

            const keys = Object.keys(values).filter(function (k) { return cols.has(k); });
            await db.query(
                `INSERT INTO equipment (${keys.join(', ')}) VALUES (${keys.map(function () { return '?'; }).join(', ')})`,
                keys.map(function (k) { return values[k]; })
            );

            res.status(201).json({ message: 'Equipment added successfully.' });
        } catch (err) {
            console.error('ADD EQUIPMENT ERROR:', err);
            res.status(500).json({ error: 'Server error while adding equipment.' });
        }
    });
});

// =====================================================================
// OWNER: TOGGLE AVAILABILITY   PUT /api/equipment/:id/toggle
// =====================================================================
router.put('/:id/toggle', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can update equipment.' });
        }
        const [rows] = await db.query(
            'SELECT availability FROM equipment WHERE id = ? AND owner_id = ?',
            [req.params.id, req.user.id]
        );
        if (rows.length === 0) {
            return res.status(404).json({ error: 'Equipment not found.' });
        }
        const next = rows[0].availability === 'Available' ? 'Not Available' : 'Available';
        await db.query('UPDATE equipment SET availability = ? WHERE id = ?', [next, req.params.id]);
        res.json({ message: 'Availability updated.', availability: next });
    } catch (err) {
        console.error('TOGGLE ERROR:', err);
        res.status(500).json({ error: 'Server error while updating equipment.' });
    }
});

// =====================================================================
// OWNER: DELETE EQUIPMENT   DELETE /api/equipment/:id
// =====================================================================
router.delete('/:id', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can delete equipment.' });
        }
        const [result] = await db.query(
            'DELETE FROM equipment WHERE id = ? AND owner_id = ?',
            [req.params.id, req.user.id]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Equipment not found.' });
        }
        res.json({ message: 'Equipment deleted.' });
    } catch (err) {
        console.error('DELETE ERROR:', err);
        if (err.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({ error: 'This equipment has rental requests and cannot be deleted.' });
        }
        res.status(500).json({ error: 'Server error while deleting equipment.' });
    }
});

module.exports = router;