/* =====================================================================
   FARMER BOOKING & PAYMENT PAGE
   Open it as:  farmer-booking.html?id=<request id>
   Load after: farmer-common.js (and the Razorpay checkout script)
   ===================================================================== */
const requestId = new URLSearchParams(window.location.search).get("id");

let currentBooking = null;
let paymentsReady = false;

function rupees(n) {
    return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function showOnly(which) {
    ["bookingLoading", "bookingError", "bookingDone", "bookingContent"].forEach(function(id) {
        document.getElementById(id).classList.toggle("hidden", id !== which);
    });
}

function showProblem(text) {
    const el = document.getElementById("bookingError");
    el.innerHTML = esc(text) + '<br><span class="bk-link" id="backToRequests">Back to My Requests</span>';
    showOnly("bookingError");
    document.getElementById("backToRequests").addEventListener("click", function() {
        window.location.href = "farmer-requests.html";
    });
}

// The Pay button works only when the agreement box is ticked
function updatePayButton() {
    const agreed = document.getElementById("agreeBox").checked;
    const canPay = currentBooking
        && currentBooking.status === "approved"
        && currentBooking.payment_status === "unpaid"
        && paymentsReady;
    document.getElementById("payBtn").disabled = !(agreed && canPay);
}

function renderBooking(data) {
    const b = data.booking;
    currentBooking = b;
    paymentsReady = data.payments_ready;

    document.querySelectorAll(".rental-hours").forEach(function(el) { el.textContent = RENTAL_HOURS; });

    document.getElementById("bkEquipment").textContent = b.equipment_name + " (" + b.category + ")";
    document.getElementById("bkDates").innerHTML =
        esc(b.start_date) + " to " + esc(b.end_date) + " — " + b.total_days + " day" + (b.total_days > 1 ? "s" : "") +
        "<br>Daily timing: " + esc(RENTAL_HOURS);

    document.getElementById("bkRentLabel").textContent =
        "Rent (" + rupees(b.price_per_day) + " × " + b.total_days + " day" + (b.total_days > 1 ? "s" : "") + ")";
    document.getElementById("bkDepositLabel").textContent =
        "Security deposit (" + data.deposit_percent + "%, refundable)";
    document.getElementById("bkRent").textContent = rupees(b.rent);
    document.getElementById("bkDeposit").textContent = rupees(b.deposit);
    document.getElementById("bkTotal").textContent = rupees(b.total);
    document.getElementById("bkPayBy").textContent = b.pay_by ? "Please pay before " + b.pay_by + ", or this booking will be cancelled." : "";

    document.getElementById("payBtn").textContent = "Pay " + rupees(b.total);

    if (!paymentsReady) {
        const msg = document.getElementById("payMessage");
        msg.textContent = "Online payment is not set up yet. Please try again later.";
        msg.className = "message error";
    }
    updatePayButton();
}

async function loadBooking() {
    if (!requestId) {
        showProblem("No booking was selected.");
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/api/payments/booking/${encodeURIComponent(requestId)}`, {
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await response.json();

        if (!response.ok) {
            showProblem(data.error || "Could not load this booking.");
            return;
        }

        const b = data.booking;

        if (b.status !== "approved") {
            showProblem("The owner has not approved this request yet.");
            return;
        }
        if (b.payment_status === "expired") {
            showProblem("The payment time is over for this booking, so it was cancelled.");
            return;
        }
        if (b.payment_status === "paid") {
            const done = document.getElementById("bookingDone");
            done.innerHTML = "✅ This booking is already paid.<br>" + esc(b.equipment_name) + " — " + rupees(b.total) +
                '<br><span class="bk-link" id="goRequests">Go to My Requests</span>';
            showOnly("bookingDone");
            document.getElementById("goRequests").addEventListener("click", function() {
                window.location.href = "farmer-requests.html";
            });
            return;
        }

        renderBooking(data);
        showOnly("bookingContent");
    } catch (err) {
        showProblem("Server error. Please try again.");
    }
}

document.getElementById("agreeBox").addEventListener("change", updatePayButton);

async function startPayment() {
    const message = document.getElementById("payMessage");
    const payBtn = document.getElementById("payBtn");

    // The server also checks this; the box is just the first guard
    if (!document.getElementById("agreeBox").checked) {
        message.textContent = "Please tick the agreement box before paying.";
        message.className = "message error";
        return;
    }
    if (typeof Razorpay === "undefined") {
        message.textContent = "The payment window could not load. Check your internet connection and reload.";
        message.className = "message error";
        return;
    }

    payBtn.disabled = true;
    message.textContent = "Starting the payment...";
    message.className = "message";

    try {
        const response = await fetch(`${API_BASE}/api/payments/create-order`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({ request_id: currentBooking.id, agreement_accepted: true })
        });
        const data = await response.json();

        if (!response.ok) {
            message.textContent = data.error || "Could not start the payment.";
            message.className = "message error";
            updatePayButton();
            return;
        }

        const options = {
            key: data.key_id,
            amount: data.amount,
            currency: data.currency,
            name: "AgriRent",
            description: currentBooking.equipment_name + " rental (rent + refundable deposit)",
            order_id: data.order_id,
            prefill: { name: loggedInUser.name, email: loggedInUser.email },
            theme: { color: "#1e5f2e" },
            handler: async function(paymentResponse) {
                message.textContent = "Confirming your payment...";
                message.className = "message";
                try {
                    const verifyResponse = await fetch(`${API_BASE}/api/payments/verify`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                        body: JSON.stringify({
                            request_id: currentBooking.id,
                            razorpay_order_id: paymentResponse.razorpay_order_id,
                            razorpay_payment_id: paymentResponse.razorpay_payment_id,
                            razorpay_signature: paymentResponse.razorpay_signature
                        })
                    });
                    const verifyData = await verifyResponse.json();

                    if (!verifyResponse.ok) {
                        message.textContent = (verifyData.error || "Could not confirm the payment.") +
                            " If money was deducted, do not pay again. Reload this page in a minute.";
                        message.className = "message error";
                        return;
                    }

                    message.textContent = verifyData.message || "Payment successful!";
                    message.className = "message success";
                    setTimeout(function() {
                        window.location.href = "farmer-requests.html";
                    }, 1800);
                } catch (err) {
                    message.textContent = "Server error while confirming. If money was deducted, do not pay again. Reload this page in a minute.";
                    message.className = "message error";
                }
            },
            modal: {
                ondismiss: function() {
                    message.textContent = "Payment window closed. You can try again.";
                    message.className = "message";
                    updatePayButton();
                }
            }
        };

        const razorpayWindow = new Razorpay(options);
        razorpayWindow.on("payment.failed", function(failure) {
            const reason = failure && failure.error && failure.error.description ? failure.error.description : "Payment failed.";
            message.textContent = reason + " You can try again.";
            message.className = "message error";
            updatePayButton();
        });
        message.textContent = "";
        razorpayWindow.open();
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
        updatePayButton();
    }
}

document.getElementById("payBtn").addEventListener("click", startPayment);

loadBooking();