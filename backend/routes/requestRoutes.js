const express = require('express');
const router = express.Router();
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');
const { sendOtpEmail } = require('../config/mailer');
const { expireUnpaidBookings, PAYMENT_WINDOW_HOURS } = require('../config/bookingExpiry');

const OTP_VALID_MINUTES = 10;

// Every rental day runs between these hours
const RENTAL_HOURS = '8:00 AM to 6:00 PM';

function isDateString(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function prettyDate(s) {
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return s;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return parseInt(m[3], 10) + ' ' + months[parseInt(m[2], 10) - 1] + ' ' + m[1];
}

function countDays(startStr, endStr) {
    return Math.round((new Date(endStr) - new Date(startStr)) / 86400000) + 1;
}

// ---------- STEP 1: SEND OTP TO THE FARMER'S EMAIL ----------
router.post('/send-booking-otp', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'farmer') {
            return res.status(403).json({ error: 'Only farmers can request equipment.' });
        }

        const { equipment_id, start_date, end_date } = req.body;
        if (!equipment_id || !isDateString(start_date) || !isDateString(end_date)) {
            return res.status(400).json({ error: 'Equipment and a valid date range are required.' });
        }
        if (new Date(end_date) < new Date(start_date)) {
            return res.status(400).json({ error: 'End date cannot be before start date.' });
        }

        const [equipRows] = await db.query('SELECT availability FROM equipment WHERE id = ?', [equipment_id]);
        if (equipRows.length === 0) {
            return res.status(404).json({ error: 'Equipment not found.' });
        }
        if (equipRows[0].availability !== 'Available') {
            return res.status(409).json({ error: 'This equipment is no longer available.' });
        }

        const [userRows] = await db.query('SELECT email FROM users WHERE id = ?', [req.user.id]);
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const expiry = new Date(Date.now() + OTP_VALID_MINUTES * 60 * 1000);

        await db.query(
            'UPDATE users SET otp_code = ?, otp_expiry = ? WHERE id = ?',
            [otp, expiry, req.user.id]
        );

        try {
            await sendOtpEmail(userRows[0].email, otp);
        } catch (mailErr) {
            console.error('EMAIL SEND FAILED:', mailErr.message);
            return res.status(500).json({ error: 'Could not send email. Check backend email configuration.' });
        }

        res.json({ message: `OTP sent to your registered email. It expires in ${OTP_VALID_MINUTES} minutes.` });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while sending OTP.' });
    }
});

// ---------- STEP 2: VERIFY OTP, THEN CREATE THE REQUEST (goes straight to the owner) ----------
router.post('/verify-and-send', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'farmer') {
            return res.status(403).json({ error: 'Only farmers can request equipment.' });
        }

        const { equipment_id, start_date, end_date, otp } = req.body;
        if (!equipment_id || !isDateString(start_date) || !isDateString(end_date) || !otp) {
            return res.status(400).json({ error: 'Missing booking details or OTP.' });
        }
        if (new Date(end_date) < new Date(start_date)) {
            return res.status(400).json({ error: 'End date cannot be before start date.' });
        }

        // Calculated on the server so it can't be tampered with
        const total_days = countDays(start_date, end_date);

        const [userRows] = await db.query(
            'SELECT otp_code, otp_expiry FROM users WHERE id = ?',
            [req.user.id]
        );
        if (userRows.length === 0) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const user = userRows[0];
        if (!user.otp_code) {
            return res.status(400).json({ error: 'No OTP was requested. Please request a new one.' });
        }
        if (new Date() > new Date(user.otp_expiry)) {
            await db.query('UPDATE users SET otp_code = NULL, otp_expiry = NULL WHERE id = ?', [req.user.id]);
            return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
        }
        if (user.otp_code !== String(otp).trim()) {
            return res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
        }

        // OTP correct: clear it and mark the farmer as verified
        await db.query(
            'UPDATE users SET otp_code = NULL, otp_expiry = NULL, is_verified = 1 WHERE id = ?',
            [req.user.id]
        );

        const [equipRows] = await db.query(
            'SELECT owner_id, name, availability FROM equipment WHERE id = ?',
            [equipment_id]
        );
        if (equipRows.length === 0) {
            return res.status(404).json({ error: 'Equipment not found.' });
        }
        if (equipRows[0].availability !== 'Available') {
            return res.status(409).json({ error: 'This equipment is no longer available.' });
        }

        const [existing] = await db.query(
            "SELECT id FROM rental_requests WHERE equipment_id = ? AND farmer_id = ? AND status = 'pending'",
            [equipment_id, req.user.id]
        );
        if (existing.length > 0) {
            return res.status(409).json({ error: 'You already have a pending request for this equipment.' });
        }

        // Old versions of the table have an admin_status column that defaults to 'pending'.
        // Requests now go straight to the owner, so mark it approved if the column exists.
        const [reqCols] = await db.query('SHOW COLUMNS FROM rental_requests');
        const hasAdminStatus = reqCols.some(function (c) { return c.Field === 'admin_status'; });

        if (hasAdminStatus) {
            await db.query(
                `INSERT INTO rental_requests (equipment_id, farmer_id, start_date, end_date, total_days, status, admin_status)
                 VALUES (?, ?, ?, ?, ?, 'pending', 'approved')`,
                [equipment_id, req.user.id, start_date, end_date, total_days]
            );
        } else {
            await db.query(
                `INSERT INTO rental_requests (equipment_id, farmer_id, start_date, end_date, total_days, status)
                 VALUES (?, ?, ?, ?, ?, 'pending')`,
                [equipment_id, req.user.id, start_date, end_date, total_days]
            );
        }

        // Notify the owner right away
        const [farmerRows] = await db.query('SELECT name FROM users WHERE id = ?', [req.user.id]);
        const farmerName = farmerRows.length ? farmerRows[0].name : 'A farmer';
        const { owner_id, name } = equipRows[0];

        await db.query(
            'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
            [owner_id, `${farmerName} requested to rent your ${name} for ${total_days} day(s) (${prettyDate(start_date)} to ${prettyDate(end_date)}), daily ${RENTAL_HOURS}.`]
        );

        res.status(201).json({ message: 'Request sent to the owner.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while sending request.' });
    }
});

// ---------- FARMER: MY REQUESTS ----------
// The owner's phone number and the exact location are sent only AFTER the farmer has paid.
router.get('/my-requests', verifyToken, async (req, res) => {
    try {
        await expireUnpaidBookings();

        const [rows] = await db.query(
            `SELECT r.id, r.status, r.requested_at,
                    DATE_FORMAT(r.start_date, '%Y-%m-%d') AS start_date,
                    DATE_FORMAT(r.end_date, '%Y-%m-%d') AS end_date,
                    r.total_days,
                    r.payment_status, r.rent_amount, r.deposit_amount, r.total_amount,
                    r.deposit_status, r.deposit_refund_amount, r.deposit_note,
                    r.late_minutes,
                    DATE_FORMAT(r.farmer_returned_at, '%d %b %Y, %l:%i %p') AS farmer_returned_at,
                    DATE_FORMAT(TIMESTAMP(r.end_date, '18:00:00'), '%d %b %Y, %l:%i %p') AS return_by,
                    DATE_FORMAT(DATE_ADD(r.approved_at, INTERVAL ${PAYMENT_WINDOW_HOURS} HOUR), '%d %b %Y, %l:%i %p') AS pay_by,
                    e.name, e.category, e.price_per_day, e.image_path,
                    CASE WHEN r.payment_status = 'paid' THEN e.latitude ELSE NULL END AS latitude,
                    CASE WHEN r.payment_status = 'paid' THEN e.longitude ELSE NULL END AS longitude,
                    u.name AS owner_name,
                    CASE WHEN r.payment_status = 'paid' THEN u.phone ELSE NULL END AS owner_phone
             FROM rental_requests r
             JOIN equipment e ON r.equipment_id = e.id
             JOIN users u ON e.owner_id = u.id
             WHERE r.farmer_id = ?
             ORDER BY r.requested_at DESC`,
            [req.user.id]
        );
        res.json({ requests: rows });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while fetching requests.' });
    }
});

// ---------- OWNER: ALL REQUESTS FOR MY EQUIPMENT ----------
// The farmer's phone number is sent only AFTER the farmer has paid.
router.get('/owner-requests', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can view this.' });
        }

        await expireUnpaidBookings();

        const [rows] = await db.query(
            `SELECT r.id, r.status, r.requested_at,
                    DATE_FORMAT(r.start_date, '%Y-%m-%d') AS start_date,
                    DATE_FORMAT(r.end_date, '%Y-%m-%d') AS end_date,
                    r.total_days,
                    r.payment_status, r.rent_amount, r.deposit_amount, r.total_amount,
                    r.deposit_status, r.deposit_refund_amount, r.deposit_note,
                    r.late_minutes,
                    DATE_FORMAT(r.farmer_returned_at, '%d %b %Y, %l:%i %p') AS farmer_returned_at,
                    DATE_FORMAT(TIMESTAMP(r.end_date, '18:00:00'), '%d %b %Y, %l:%i %p') AS return_by,
                    DATE_FORMAT(DATE_ADD(r.approved_at, INTERVAL ${PAYMENT_WINDOW_HOURS} HOUR), '%d %b %Y, %l:%i %p') AS pay_by,
                    e.name AS equipment_name,
                    u.name AS farmer_name,
                    CASE WHEN r.payment_status = 'paid' THEN u.phone ELSE NULL END AS farmer_phone
             FROM rental_requests r
             JOIN equipment e ON r.equipment_id = e.id
             JOIN users u ON r.farmer_id = u.id
             WHERE e.owner_id = ?
             ORDER BY r.requested_at DESC`,
            [req.user.id]
        );
        res.json({ requests: rows });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while fetching requests.' });
    }
});

// ---------- OWNER: APPROVE / REJECT A REQUEST ----------
// Approving starts the payment window: the farmer must pay in time or the booking is cancelled.
router.put('/:id/status', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can update requests.' });
        }

        const { id } = req.params;
        const { status } = req.body;
        if (!['approved', 'rejected'].includes(status)) {
            return res.status(400).json({ error: 'Invalid status.' });
        }

        const [rows] = await db.query(
            `SELECT r.id, r.status, r.farmer_id, r.equipment_id,
                    e.name AS equipment_name, e.availability
             FROM rental_requests r
             JOIN equipment e ON r.equipment_id = e.id
             WHERE r.id = ? AND e.owner_id = ?`,
            [id, req.user.id]
        );
        if (rows.length === 0) {
            return res.status(404).json({ error: 'Request not found.' });
        }

        const { farmer_id, equipment_id, equipment_name } = rows[0];

        if (rows[0].status !== 'pending') {
            return res.status(409).json({ error: 'This request was already decided.' });
        }
        if (status === 'approved' && rows[0].availability !== 'Available') {
            return res.status(409).json({ error: 'This equipment is not available right now.' });
        }

        if (status === 'approved') {
            await db.query("UPDATE rental_requests SET status = 'approved', approved_at = NOW() WHERE id = ?", [id]);

            await db.query(
                'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
                [farmer_id, `Your request for ${equipment_name} was approved. Please pay within ${PAYMENT_WINDOW_HOURS} hours to confirm your booking. Timing: daily ${RENTAL_HOURS}.`]
            );

            // Mark the equipment unavailable so no one else can request it
            await db.query("UPDATE equipment SET availability = 'Not Available' WHERE id = ?", [equipment_id]);

            // Auto-reject other pending requests for the same equipment
            const [otherPending] = await db.query(
                "SELECT id, farmer_id FROM rental_requests WHERE equipment_id = ? AND id != ? AND status = 'pending'",
                [equipment_id, id]
            );

            for (const other of otherPending) {
                await db.query("UPDATE rental_requests SET status = 'rejected' WHERE id = ?", [other.id]);
                await db.query(
                    'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
                    [other.farmer_id, `Your request for ${equipment_name} was rejected because the equipment was booked by another farmer.`]
                );
            }
        } else {
            await db.query("UPDATE rental_requests SET status = 'rejected' WHERE id = ?", [id]);
            await db.query(
                'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
                [farmer_id, `Your request for ${equipment_name} was rejected.`]
            );
        }

        res.json({ message: 'Request updated.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while updating request.' });
    }
});

module.exports = router;