const express = require('express');
const router = express.Router();
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');
const { razorpay, keyId, keySecret } = require('../config/razorpay');
const { expireUnpaidBookings, PAYMENT_WINDOW_HOURS } = require('../config/bookingExpiry');
const { DEPOSIT_PERCENT, round2, calcAmounts, toPaise, isValidSignature } = require('../config/paymentMath');

// The rental day ends at this time on the last day of the booking
const RETURN_TIME = '18:00:00';

// "on time" or "late by 2 hours 10 minutes"
function lateText(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    if (m === 0) return 'on time';
    const h = Math.floor(m / 60);
    const rest = m % 60;
    const parts = [];
    if (h > 0) parts.push(h + (h === 1 ? ' hour' : ' hours'));
    if (rest > 0) parts.push(rest + (rest === 1 ? ' minute' : ' minutes'));
    return 'late by ' + parts.join(' ');
}

const BOOKING_SELECT = `
    SELECT r.id, r.farmer_id, r.status, r.payment_status, r.total_days, r.razorpay_order_id,
           r.rent_amount, r.deposit_amount, r.total_amount, r.deposit_status,
           DATE_FORMAT(r.start_date, '%Y-%m-%d') AS start_date,
           DATE_FORMAT(r.end_date, '%Y-%m-%d') AS end_date,
           DATE_FORMAT(DATE_ADD(r.approved_at, INTERVAL ${PAYMENT_WINDOW_HOURS} HOUR), '%d %b %Y, %l:%i %p') AS pay_by,
           e.name AS equipment_name, e.category, e.price_per_day, e.owner_id
    FROM rental_requests r
    JOIN equipment e ON r.equipment_id = e.id`;

async function loadFarmerBooking(requestId, farmerId) {
    const [rows] = await db.query(BOOKING_SELECT + ' WHERE r.id = ? AND r.farmer_id = ?', [requestId, farmerId]);
    return rows[0] || null;
}

// Marks a booking as paid (only once) and tells both people
async function markPaid(booking, paymentId) {
    const [result] = await db.query(
        `UPDATE rental_requests
         SET payment_status = 'paid', razorpay_payment_id = ?, paid_at = NOW(), deposit_status = 'held'
         WHERE id = ? AND payment_status = 'unpaid'`,
        [paymentId, booking.id]
    );
    if (result.affectedRows === 0) return false;

    const [farmerRows] = await db.query('SELECT name FROM users WHERE id = ?', [booking.farmer_id]);
    const farmerName = farmerRows.length ? farmerRows[0].name : 'The farmer';

    await db.query(
        'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
        [booking.owner_id, `${farmerName} paid for ${booking.equipment_name}. The booking is confirmed.`]
    );
    await db.query(
        'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
        [booking.farmer_id, `Your payment for ${booking.equipment_name} was received. Your booking is confirmed.`]
    );
    return true;
}

// If the farmer paid but closed the browser before we heard back, ask Razorpay directly
async function syncOrderPayment(booking) {
    if (!razorpay || !booking.razorpay_order_id || booking.payment_status !== 'unpaid') return false;
    try {
        const result = await razorpay.orders.fetchPayments(booking.razorpay_order_id);
        const captured = (result.items || []).find(function (p) { return p.status === 'captured'; });
        if (captured) {
            return await markPaid(booking, captured.id);
        }
    } catch (err) {
        console.error('PAYMENT SYNC ERROR:', err.message);
    }
    return false;
}

// =====================================================================
// FARMER: BOOKING DETAILS FOR THE PAYMENT PAGE   GET /api/payments/booking/:id
// =====================================================================
router.get('/booking/:id', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'farmer') {
            return res.status(403).json({ error: 'Only farmers can pay for a booking.' });
        }

        await expireUnpaidBookings();

        let booking = await loadFarmerBooking(req.params.id, req.user.id);
        if (!booking) return res.status(404).json({ error: 'Booking not found.' });

        if (booking.payment_status === 'unpaid') {
            const nowPaid = await syncOrderPayment(booking);
            if (nowPaid) booking = await loadFarmerBooking(req.params.id, req.user.id);
        }

        const amounts = booking.payment_status === 'unpaid'
            ? calcAmounts(booking.price_per_day, booking.total_days)
            : {
                rent: round2(booking.rent_amount),
                deposit: round2(booking.deposit_amount),
                total: round2(booking.total_amount)
            };

        res.json({
            booking: {
                id: booking.id,
                status: booking.status,
                payment_status: booking.payment_status,
                equipment_name: booking.equipment_name,
                category: booking.category,
                price_per_day: booking.price_per_day,
                start_date: booking.start_date,
                end_date: booking.end_date,
                total_days: booking.total_days,
                pay_by: booking.pay_by,
                rent: amounts.rent,
                deposit: amounts.deposit,
                total: amounts.total
            },
            deposit_percent: DEPOSIT_PERCENT,
            payments_ready: !!razorpay
        });
    } catch (err) {
        console.error('BOOKING DETAILS ERROR:', err);
        res.status(500).json({ error: 'Server error while loading the booking.' });
    }
});

// =====================================================================
// FARMER: START THE PAYMENT   POST /api/payments/create-order
// The farmer must have accepted the agreement, or the server refuses.
// =====================================================================
router.post('/create-order', verifyToken, async (req, res) => {
    try {
        if (!razorpay) {
            return res.status(503).json({ error: 'Online payment is not set up yet.' });
        }
        if (req.user.user_type !== 'farmer') {
            return res.status(403).json({ error: 'Only farmers can pay for a booking.' });
        }

        const { request_id, agreement_accepted } = req.body;

        if (agreement_accepted !== true) {
            return res.status(400).json({ error: 'You must accept the rental agreement before paying.' });
        }

        await expireUnpaidBookings();

        const booking = await loadFarmerBooking(request_id, req.user.id);
        if (!booking) return res.status(404).json({ error: 'Booking not found.' });
        if (booking.status !== 'approved') {
            return res.status(409).json({ error: 'The owner has not approved this request yet.' });
        }
        if (booking.payment_status === 'paid') {
            return res.status(409).json({ error: 'This booking is already paid.' });
        }
        if (booking.payment_status === 'expired') {
            return res.status(409).json({ error: 'The payment time is over for this booking.' });
        }

        const amounts = calcAmounts(booking.price_per_day, booking.total_days);

        const order = await razorpay.orders.create({
            amount: toPaise(amounts.total),
            currency: 'INR',
            receipt: 'req_' + booking.id,
            notes: { request_id: String(booking.id) }
        });

        await db.query(
            `UPDATE rental_requests
             SET rent_amount = ?, deposit_amount = ?, total_amount = ?,
                 razorpay_order_id = ?, agreement_accepted_at = NOW()
             WHERE id = ?`,
            [amounts.rent, amounts.deposit, amounts.total, order.id, booking.id]
        );

        res.json({
            order_id: order.id,
            amount: order.amount,
            currency: order.currency,
            key_id: keyId
        });
    } catch (err) {
        console.error('CREATE ORDER ERROR:', err);
        res.status(500).json({ error: 'Could not start the payment. Please try again.' });
    }
});

// =====================================================================
// FARMER: CONFIRM THE PAYMENT   POST /api/payments/verify
// =====================================================================
router.post('/verify', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'farmer') {
            return res.status(403).json({ error: 'Only farmers can pay for a booking.' });
        }

        const { request_id, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
        if (!request_id || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ error: 'Payment details are missing.' });
        }

        const booking = await loadFarmerBooking(request_id, req.user.id);
        if (!booking || booking.razorpay_order_id !== razorpay_order_id) {
            return res.status(400).json({ error: 'This payment does not match your booking.' });
        }

        if (!isValidSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, keySecret)) {
            return res.status(400).json({ error: 'The payment could not be verified.' });
        }

        if (booking.payment_status === 'paid') {
            return res.json({ message: 'Payment already received.' });
        }

        if (booking.payment_status !== 'unpaid') {
            // Paid after the time was over: give the money back
            try {
                await razorpay.payments.refund(razorpay_payment_id, { amount: toPaise(booking.total_amount) });
            } catch (refundErr) {
                console.error('LATE PAYMENT REFUND ERROR:', refundErr.message);
            }
            return res.status(409).json({ error: 'The payment time was over. Your money will be refunded in 5-7 working days.' });
        }

        await markPaid(booking, razorpay_payment_id);
        res.json({ message: 'Payment successful! Your booking is confirmed.' });
    } catch (err) {
        console.error('VERIFY PAYMENT ERROR:', err);
        res.status(500).json({ error: 'Server error while confirming the payment.' });
    }
});

// =====================================================================
// FARMER: "I RETURNED THE EQUIPMENT"   PUT /api/payments/:id/mark-returned
// Saves the time and tells the owner whether it was on time.
// =====================================================================
router.put('/:id/mark-returned', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'farmer') {
            return res.status(403).json({ error: 'Only the farmer can mark the equipment as returned.' });
        }

        const [rows] = await db.query(
            `SELECT r.id, r.farmer_id, r.payment_status, r.deposit_status, r.farmer_returned_at,
                    e.owner_id, e.name AS equipment_name,
                    GREATEST(TIMESTAMPDIFF(MINUTE, TIMESTAMP(r.end_date, '${RETURN_TIME}'), NOW()), 0) AS late_minutes
             FROM rental_requests r
             JOIN equipment e ON r.equipment_id = e.id
             WHERE r.id = ? AND r.farmer_id = ?`,
            [req.params.id, req.user.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const row = rows[0];
        if (row.payment_status !== 'paid' || row.deposit_status !== 'held') {
            return res.status(409).json({ error: 'Only a paid booking that is still open can be marked as returned.' });
        }
        if (row.farmer_returned_at) {
            return res.status(409).json({ error: 'You already marked this equipment as returned.' });
        }

        const late = Number(row.late_minutes || 0);

        const [result] = await db.query(
            'UPDATE rental_requests SET farmer_returned_at = NOW(), late_minutes = ? WHERE id = ? AND farmer_returned_at IS NULL',
            [late, row.id]
        );
        if (result.affectedRows === 0) {
            return res.status(409).json({ error: 'You already marked this equipment as returned.' });
        }

        const [farmerRows] = await db.query('SELECT name FROM users WHERE id = ?', [req.user.id]);
        const farmerName = farmerRows.length ? farmerRows[0].name : 'The farmer';

        await db.query(
            'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
            [row.owner_id, `${farmerName} says ${row.equipment_name} was returned (${lateText(late)}). Please check it and settle the deposit.`]
        );

        res.json({ message: 'Marked as returned. The owner will check the equipment and settle your deposit.', late_minutes: late });
    } catch (err) {
        console.error('MARK RETURNED ERROR:', err);
        res.status(500).json({ error: 'Server error while marking the return.' });
    }
});

// =====================================================================
// OWNER PAYS THE DEPOSIT BACK THROUGH RAZORPAY
//
//   1) POST /api/payments/:id/refund-order   the owner chooses how much goes back
//   2) the owner pays in the Razorpay window (card, OTP and so on)
//   3) POST /api/payments/:id/refund-verify  we check the payment, then Razorpay
//                                            sends the money to the farmer
//   4) POST /api/payments/:id/refund-resume  tries again if step 3 failed
// =====================================================================

const SETTLE_SELECT = `
    SELECT r.id, r.farmer_id, r.equipment_id, r.payment_status, r.deposit_status, r.deposit_amount,
           r.razorpay_payment_id, r.farmer_returned_at, r.late_minutes,
           r.settle_keep_amount, r.settle_refund_amount, r.settle_reason,
           r.settle_order_id, r.settle_payment_id,
           e.name AS equipment_name
    FROM rental_requests r
    JOIN equipment e ON r.equipment_id = e.id`;

async function loadOwnerSettlement(requestId, ownerId) {
    const [rows] = await db.query(SETTLE_SELECT + ' WHERE r.id = ? AND e.owner_id = ?', [requestId, ownerId]);
    return rows[0] || null;
}

function isSettled(row) {
    return ['refunded', 'partly_kept', 'kept'].indexOf(row.deposit_status) !== -1;
}

// Did the owner already pay for this order? (for example the window was closed too early)
async function findCapturedPayment(orderId) {
    try {
        const result = await razorpay.orders.fetchPayments(orderId);
        return (result.items || []).find(function (p) { return p.status === 'captured'; }) || null;
    } catch (err) {
        console.error('ORDER LOOKUP ERROR:', err.message);
        return null;
    }
}

// Protects against sending the same refund to the farmer twice
async function refundAlreadyMade(paymentId, requestId) {
    try {
        const list = await razorpay.payments.fetchMultipleRefund(paymentId);
        return (list.items || []).some(function (x) {
            return x.notes && x.notes.purpose === 'deposit refund' && String(x.notes.request_id) === String(requestId);
        });
    } catch (err) {
        return false;
    }
}

// Saves the final result and tells the farmer (with the reason, if money was kept)
async function finalizeSettlement(row, keep, refund, reason) {
    const deposit = round2(row.deposit_amount);
    const depositStatus = keep === 0 ? 'refunded' : (refund === 0 ? 'kept' : 'partly_kept');

    let returnedAtSql = 'farmer_returned_at';
    let lateMinutes = Number(row.late_minutes || 0);
    if (!row.farmer_returned_at) {
        const [lateRows] = await db.query(
            `SELECT GREATEST(TIMESTAMPDIFF(MINUTE, TIMESTAMP(end_date, '${RETURN_TIME}'), NOW()), 0) AS late_minutes
             FROM rental_requests WHERE id = ?`,
            [row.id]
        );
        lateMinutes = lateRows.length ? Number(lateRows[0].late_minutes || 0) : 0;
        returnedAtSql = 'NOW()';
    }

    await db.query(
        `UPDATE rental_requests
         SET deposit_status = ?, deposit_refund_amount = ?, deposit_note = ?,
             returned_at = ${returnedAtSql}, late_minutes = ?
         WHERE id = ?`,
        [depositStatus, refund, keep > 0 ? reason : null, lateMinutes, row.id]
    );

    await db.query("UPDATE equipment SET availability = 'Available' WHERE id = ?", [row.equipment_id]);

    let message;
    if (depositStatus === 'refunded') {
        message = `The owner paid back your full deposit of ₹${deposit} for ${row.equipment_name}. It reaches your card or UPI in about 5-7 working days.`;
    } else if (depositStatus === 'partly_kept') {
        message = `The owner kept ₹${keep} of your ₹${deposit} deposit for ${row.equipment_name}. Reason: ${reason}. ₹${refund} is on its way back to you (about 5-7 working days).`;
    } else {
        message = `The owner kept your deposit of ₹${deposit} for ${row.equipment_name}. Reason: ${reason}.`;
    }
    await db.query('INSERT INTO notifications (user_id, message) VALUES (?, ?)', [row.farmer_id, message]);

    return depositStatus;
}

// The owner has paid: now Razorpay sends the money back to the farmer's card or UPI
async function completeRefund(row, ownerPaymentId) {
    const keep = round2(row.settle_keep_amount || 0);
    const refund = round2(row.settle_refund_amount || 0);
    const reason = String(row.settle_reason || '');

    // Remember that the owner has paid, so a failure below can be retried without paying again
    await db.query(
        "UPDATE rental_requests SET settle_payment_id = ?, deposit_status = 'refund_due' WHERE id = ? AND deposit_status IN ('held', 'refund_due')",
        [ownerPaymentId, row.id]
    );

    if (refund > 0) {
        const alreadyDone = await refundAlreadyMade(row.razorpay_payment_id, row.id);
        if (!alreadyDone) {
            try {
                await razorpay.payments.refund(row.razorpay_payment_id, {
                    amount: toPaise(refund),
                    notes: { request_id: String(row.id), purpose: 'deposit refund' }
                });
            } catch (refundErr) {
                console.error('SEND REFUND TO FARMER ERROR:', refundErr);
                return { ok: false };
            }
        }
    }

    const depositStatus = await finalizeSettlement(row, keep, refund, reason);
    return { ok: true, depositStatus: depositStatus, keep: keep, refund: refund };
}

// ---------- STEP 1: the owner chooses the amounts ----------
router.post('/:id/refund-order', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can pay back a deposit.' });
        }

        const row = await loadOwnerSettlement(req.params.id, req.user.id);
        if (!row) return res.status(404).json({ error: 'Booking not found.' });
        if (row.payment_status !== 'paid' || row.deposit_status !== 'held') {
            return res.status(409).json({ error: 'There is no deposit waiting to be settled for this booking.' });
        }

        const deposit = round2(row.deposit_amount);
        const giveBack = round2(req.body.give_back);
        const reason = String(req.body.reason || '').trim();

        if (isNaN(giveBack) || giveBack < 0 || giveBack > deposit) {
            return res.status(400).json({ error: 'The amount to give back must be between ₹0 and ₹' + deposit + '.' });
        }

        const keep = round2(deposit - giveBack);
        if (keep > 0 && reason.length < 5) {
            return res.status(400).json({ error: 'Please write why you are keeping ₹' + keep + ' (at least 5 letters). The farmer will see it.' });
        }

        // Nothing goes back: no payment is needed, just save the decision
        if (giveBack === 0) {
            const status = await finalizeSettlement(row, keep, 0, reason);
            return res.json({ done: true, deposit_status: status, kept: keep, refunded: 0 });
        }

        if (!razorpay) {
            return res.status(503).json({ error: 'Online payment is not set up yet.' });
        }

        // If the owner already paid for an earlier try, do not ask for money again
        if (row.settle_order_id) {
            const paid = await findCapturedPayment(row.settle_order_id);
            if (paid) {
                return res.status(409).json({ already_paid: true, error: 'You already paid for this. Press "Retry sending to the farmer" and you will not be charged again.' });
            }
        }

        const order = await razorpay.orders.create({
            amount: toPaise(giveBack),
            currency: 'INR',
            receipt: 'refund_' + row.id,
            notes: { request_id: String(row.id), purpose: 'owner pays deposit back' }
        });

        await db.query(
            `UPDATE rental_requests
             SET settle_keep_amount = ?, settle_refund_amount = ?, settle_reason = ?,
                 settle_order_id = ?, settle_payment_id = NULL
             WHERE id = ? AND deposit_status = 'held'`,
            [keep, giveBack, keep > 0 ? reason : null, order.id, row.id]
        );

        res.json({
            order_id: order.id,
            amount: order.amount,
            currency: order.currency,
            key_id: keyId,
            keep: keep,
            give_back: giveBack
        });
    } catch (err) {
        console.error('REFUND ORDER ERROR:', err);
        res.status(500).json({ error: 'Could not start the payment. Please try again.' });
    }
});

// ---------- STEP 3: confirm the owner's payment and send the money to the farmer ----------
router.post('/:id/refund-verify', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can pay back a deposit.' });
        }

        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ error: 'Payment details are missing.' });
        }

        const row = await loadOwnerSettlement(req.params.id, req.user.id);
        if (!row || row.settle_order_id !== razorpay_order_id) {
            return res.status(400).json({ error: 'This payment does not match the booking.' });
        }

        if (!isValidSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, keySecret)) {
            return res.status(400).json({ error: 'The payment could not be verified.' });
        }

        if (isSettled(row)) {
            return res.json({ message: 'This deposit was already settled.', deposit_status: row.deposit_status });
        }

        const result = await completeRefund(row, razorpay_payment_id);
        if (!result.ok) {
            return res.status(502).json({
                error: 'Your payment was received, but sending the money to the farmer failed. Press "Retry sending to the farmer". You will not be charged again.'
            });
        }

        res.json({
            message: 'Payment successful. The money is on its way to the farmer.',
            deposit_status: result.depositStatus,
            kept: result.keep,
            refunded: result.refund
        });
    } catch (err) {
        console.error('REFUND VERIFY ERROR:', err);
        res.status(500).json({ error: 'Server error while confirming the payment.' });
    }
});

// ---------- STEP 4: try again without charging the owner a second time ----------
router.post('/:id/refund-resume', verifyToken, async (req, res) => {
    try {
        if (req.user.user_type !== 'owner') {
            return res.status(403).json({ error: 'Only owners can pay back a deposit.' });
        }
        if (!razorpay) {
            return res.status(503).json({ error: 'Online payment is not set up yet.' });
        }

        const row = await loadOwnerSettlement(req.params.id, req.user.id);
        if (!row) return res.status(404).json({ error: 'Booking not found.' });

        if (isSettled(row)) {
            return res.json({ message: 'This deposit was already settled.', deposit_status: row.deposit_status });
        }

        let ownerPaymentId = null;
        if (row.deposit_status === 'refund_due' && row.settle_payment_id) {
            ownerPaymentId = row.settle_payment_id;
        } else if (row.deposit_status === 'held' && row.settle_order_id) {
            const paid = await findCapturedPayment(row.settle_order_id);
            if (paid) ownerPaymentId = paid.id;
        }

        if (!ownerPaymentId) {
            return res.status(409).json({ error: 'No payment was found for this deposit.' });
        }

        const result = await completeRefund(row, ownerPaymentId);
        if (!result.ok) {
            return res.status(502).json({ error: 'The money could not be sent to the farmer right now. You will not be charged again. Please try again in a few minutes.' });
        }

        res.json({
            message: 'Done. The money is on its way to the farmer.',
            deposit_status: result.depositStatus,
            kept: result.keep,
            refunded: result.refund
        });
    } catch (err) {
        console.error('REFUND RESUME ERROR:', err);
        res.status(500).json({ error: 'Server error while retrying.' });
    }
});

module.exports = router;