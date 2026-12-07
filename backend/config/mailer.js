const nodemailer = require('nodemailer');
require('dotenv').config();

const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

async function sendResetEmail(toEmail, resetLink) {
    await transporter.sendMail({
        from: `"AgriRent" <${process.env.EMAIL_USER}>`,
        to: toEmail,
        subject: 'Reset your AgriRent password',
        html: `
            <p>You requested a password reset.</p>
            <p><a href="${resetLink}">Click here to reset your password</a></p>
            <p>This link expires in 15 minutes. If you didn't request this, ignore this email.</p>
        `
    });
}

async function sendOtpEmail(toEmail, otp) {
    await transporter.sendMail({
        from: `"AgriRent" <${process.env.EMAIL_USER}>`,
        to: toEmail,
        subject: 'Your AgriRent Verification Code',
        html: `
            <p>Your verification code is:</p>
            <h2 style="letter-spacing: 6px;">${otp}</h2>
            <p>This code expires in 10 minutes. If you didn't request this, ignore this email.</p>
        `
    });
}

module.exports = { sendResetEmail, sendOtpEmail };