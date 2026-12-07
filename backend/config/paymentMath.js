const crypto = require('crypto');

// Security deposit = this % of the rent (change this one number to change the deposit)
const DEPOSIT_PERCENT = 25;

function round2(n) {
    return Math.round(Number(n) * 100) / 100;
}

// All money is calculated here on the server, never taken from the browser
function calcAmounts(pricePerDay, totalDays) {
    const rent = round2(Number(pricePerDay) * Number(totalDays));
    const deposit = round2(rent * DEPOSIT_PERCENT / 100);
    const total = round2(rent + deposit);
    return { rent: rent, deposit: deposit, total: total };
}

// Razorpay works in paise (1 rupee = 100 paise)
function toPaise(amount) {
    return Math.round(Number(amount) * 100);
}

// Checks that the payment really came from Razorpay
function isValidSignature(orderId, paymentId, signature, secret) {
    if (!orderId || !paymentId || !signature || !secret) return false;
    const expected = crypto
        .createHmac('sha256', secret)
        .update(orderId + '|' + paymentId)
        .digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(String(signature));
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

module.exports = { DEPOSIT_PERCENT, round2, calcAmounts, toPaise, isValidSignature };