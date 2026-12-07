const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const db = require('../config/db');
const { sendResetEmail } = require('../config/mailer');

// ---------- REGISTER ----------
router.post('/register', async (req, res) => {
    try {
        const { name, phone, email, password, district, taluk, village, user_type } = req.body;

        if (!name || !phone || !email || !password || !user_type) {
            return res.status(400).json({ error: 'All required fields must be filled.' });
        }

        const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            return res.status(409).json({ error: 'An account with this email already exists.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await db.query(
            `INSERT INTO users (name, phone, email, password, district, taluk, village, user_type)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [name, phone, email, hashedPassword, district, taluk, village, user_type]
        );

        res.status(201).json({ message: 'Registration successful. You can now log in.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error during registration.' });
    }
});

// ---------- LOGIN ----------
router.post('/login', async (req, res) => {
    try {
        const { email, password, user_type } = req.body;

        const [rows] = await db.query(
            'SELECT * FROM users WHERE email = ? AND user_type = ?',
            [email, user_type]
        );
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const user = rows[0];
        const match = await bcrypt.compare(password, user.password);
        if (!match) {
            return res.status(401).json({ error: 'Invalid email or password.' });
        }

        const token = jwt.sign(
            { id: user.id, user_type: user.user_type, email: user.email },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            token,
            user: { id: user.id, name: user.name, email: user.email, user_type: user.user_type }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error during login.' });
    }
});

// ---------- FORGOT PASSWORD ----------
router.post('/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({ error: 'Email is required.' });
        }

        const [rows] = await db.query('SELECT id FROM users WHERE email = ?', [email]);

        if (rows.length === 0) {
            return res.json({ message: 'If that email exists, a reset link has been sent.' });
        }

        const resetToken = crypto.randomBytes(32).toString('hex');
        const expiry = new Date(Date.now() + 15 * 60 * 1000);

        await db.query(
            'UPDATE users SET reset_token = ?, reset_token_expiry = ? WHERE email = ?',
            [resetToken, expiry, email]
        );

        const resetLink = `${process.env.CLIENT_URL}/reset-password.html?token=${resetToken}`;

        try {
            await sendResetEmail(email, resetLink);
        } catch (emailErr) {
            console.error('EMAIL SEND FAILED:', emailErr.message);
            return res.status(500).json({ error: 'Could not send reset email. Check backend email configuration in .env' });
        }

        res.json({ message: 'If that email exists, a reset link has been sent.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error. Try again later.' });
    }
});

// ---------- RESET PASSWORD ----------
router.post('/reset-password/:token', async (req, res) => {
    try {
        const { token } = req.params;
        const { password } = req.body;

        if (!password) {
            return res.status(400).json({ error: 'Password is required.' });
        }

        const [rows] = await db.query(
            'SELECT id FROM users WHERE reset_token = ? AND reset_token_expiry > NOW()',
            [token]
        );

        if (rows.length === 0) {
            return res.status(400).json({ error: 'Reset link is invalid or has expired.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        await db.query(
            'UPDATE users SET password = ?, reset_token = NULL, reset_token_expiry = NULL WHERE id = ?',
            [hashedPassword, rows[0].id]
        );

        res.json({ message: 'Password reset successful. You can now log in.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error. Try again later.' });
    }
});

module.exports = router;