const Razorpay = require('razorpay');
require('dotenv').config();

const keyId = process.env.RAZORPAY_KEY_ID;
const keySecret = process.env.RAZORPAY_KEY_SECRET;

// If the keys are missing, the server still starts; payment routes just say "not set up".
let razorpay = null;
if (keyId && keySecret) {
    razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
} else {
    console.warn('Razorpay keys are missing in .env - online payment is switched off.');
}

module.exports = { razorpay, keyId, keySecret };