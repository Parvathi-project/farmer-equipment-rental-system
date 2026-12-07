const express = require('express');
const router = express.Router();
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');
const { sendOtpEmail } = require('../config/mailer');

const OTP_VALID_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;

// ---------- SEND / RESEND OTP ----------
router.post('/send-otp', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners need verification.' });
        }

        const [rows] = await db.query(
            'SELECT email, is_verified, otp_expiry FROM users WHERE id = ?',
            [req.user.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

        const user = rows[0];

        if (user.is_verified) {
            return res.json({ message: 'Already verified.', alreadyVerified: true });
        }

        // Cooldown check: block resending too quickly
        if (user.otp_expiry) {
            const expiryTime = new Date(user.otp_expiry).getTime();
            const issuedAtApprox = expiryTime - OTP_VALID_MINUTES * 60 * 1000;
            const secondsSinceIssued = (Date.now() - issuedAtApprox) / 1000;
            if (secondsSinceIssued < RESEND_COOLDOWN_SECONDS) {
                const waitMore = Math.ceil(RESEND_COOLDOWN_SECONDS - secondsSinceIssued);
                return res.status(429).json({ error: `Please wait ${waitMore} seconds before requesting another code.` });
            }
        }

        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const expiry = new Date(Date.now() + OTP_VALID_MINUTES * 60 * 1000);

        await db.query(
            'UPDATE users SET otp_code = ?, otp_expiry = ? WHERE id = ?',
            [otp, expiry, req.user.id]
        );

        try {
            await sendOtpEmail(user.email, otp);
        } catch (mailErr) {
            console.error('EMAIL SEND FAILED:', mailErr.message);
            return res.status(500).json({ error: 'Could not send email. Check backend email configuration in .env (EMAIL_USER / EMAIL_PASS).' });
        }

        res.json({ message: 'OTP sent to your registered email. It expires in ' + OTP_VALID_MINUTES + ' minutes.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while sending OTP.' });
    }
});

// ---------- VERIFY OTP ----------
router.post('/verify-otp', verifyToken, async (req, res) => {
    try {
        const { otp } = req.body;
        if (!otp) return res.status(400).json({ error: 'Please enter the OTP.' });

        const [rows] = await db.query(
            'SELECT otp_code, otp_expiry FROM users WHERE id = ?',
            [req.user.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

        const user = rows[0];

        if (!user.otp_code) {
            return res.status(400).json({ error: 'No OTP was requested. Please request a new one.' });
        }
        if (new Date() > new Date(user.otp_expiry)) {
            await db.query('UPDATE users SET otp_code = NULL, otp_expiry = NULL WHERE id = ?', [req.user.id]);
            return res.status(400).json({ error: 'OTP has expired. Please request a new one.' });
        }
        if (user.otp_code !== otp.trim()) {
            return res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
        }

        await db.query(
            'UPDATE users SET is_verified = 1, otp_code = NULL, otp_expiry = NULL WHERE id = ?',
            [req.user.id]
        );

        res.json({ message: 'Email verified successfully!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error while verifying OTP.' });
    }
});

module.exports = router;