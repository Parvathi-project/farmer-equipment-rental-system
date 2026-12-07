const db = require('./db');

// An approved request must be paid within this many hours
const PAYMENT_WINDOW_HOURS = 24;

// Cancels approved requests that were not paid in time and frees the equipment again
async function expireUnpaidBookings() {
    try {
        const [rows] = await db.query(
            `SELECT r.id, r.farmer_id, r.equipment_id, e.owner_id, e.name AS equipment_name
             FROM rental_requests r
             JOIN equipment e ON r.equipment_id = e.id
             WHERE r.status = 'approved'
               AND r.payment_status = 'unpaid'
               AND r.approved_at IS NOT NULL
               AND r.approved_at < (NOW() - INTERVAL ${PAYMENT_WINDOW_HOURS} HOUR)`
        );

        for (const row of rows) {
            const [result] = await db.query(
                "UPDATE rental_requests SET payment_status = 'expired' WHERE id = ? AND payment_status = 'unpaid'",
                [row.id]
            );
            if (result.affectedRows === 0) continue;

            await db.query("UPDATE equipment SET availability = 'Available' WHERE id = ?", [row.equipment_id]);

            await db.query(
                'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
                [row.farmer_id, `The payment time for ${row.equipment_name} is over, so the booking was cancelled.`]
            );
            await db.query(
                'INSERT INTO notifications (user_id, message) VALUES (?, ?)',
                [row.owner_id, `The farmer did not pay in time for ${row.equipment_name}. It is available again.`]
            );
        }
    } catch (err) {
        console.error('BOOKING EXPIRY ERROR:', err.message);
    }
}

module.exports = { expireUnpaidBookings, PAYMENT_WINDOW_HOURS };