/* =====================================================================
   OWNER "RENTAL REQUESTS" PAGE
   Load after: owner-common.js (and the Razorpay checkout script)
   - Approve starts a 24-hour payment window for the farmer.
   - The farmer's phone number arrives only after the farmer has paid.
   - When the equipment comes back, the owner pays the deposit back
     through Razorpay (card, UPI, OTP and so on), exactly like the
     farmer paid. If the owner keeps some money, a reason is needed
     and the farmer is told.
   ===================================================================== */
function rupees(n) {
    return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function round2(n) {
    return Math.round(Number(n) * 100) / 100;
}

// "on time" or "late by 2 hours 10 minutes"
function lateText(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    if (m === 0) return "on time";
    const h = Math.floor(m / 60);
    const rest = m % 60;
    const parts = [];
    if (h > 0) parts.push(h + (h === 1 ? " hour" : " hours"));
    if (rest > 0) parts.push(rest + (rest === 1 ? " minute" : " minutes"));
    return "late by " + parts.join(" ");
}

/* ---------- the small helpers of the "give back" box ---------- */
// how much the + and - buttons change the amount
function stepFor(deposit) {
    return deposit >= 500 ? 50 : (deposit >= 100 ? 10 : 1);
}

// the amount can never be below 0 or above the deposit
function clampGive(value, deposit) {
    let v = Number(value);
    if (isNaN(v) || v < 0) v = 0;
    if (v > deposit) v = deposit;
    return round2(v);
}

function payButtonText(give, keep) {
    if (give <= 0) return "Keep the full deposit (nothing to pay)";
    if (keep <= 0) return "Pay " + rupees(give) + " back to the farmer";
    return "Pay " + rupees(give) + " back and keep " + rupees(keep);
}

/* ---------- messages shown at the top of the list ---------- */
let pendingBanner = null;

function bannerHtml() {
    if (!pendingBanner) return "";
    const b = pendingBanner;
    pendingBanner = null;
    const good = b.type === "success";
    return `<div style="margin:12px 0;padding:12px 16px;border-radius:8px;font-size:14px;font-weight:600;line-height:1.5;
                background:${good ? "#eaf7eb" : "#fbeae3"};color:${good ? "#1e5f2e" : "#a64b2a"};
                border:1px solid ${good ? "#bfe3c4" : "#f0c9bb"};">${good ? "✅ " : "⚠️ "}${esc(b.text)}</div>`;
}

// Reads the server answer without crashing if the server sent a web page instead of data
async function safeJson(response) {
    try {
        return await response.json();
    } catch (err) {
        return { error: "The server did not give a proper answer (status " + response.status + "). Check that the server was restarted with the new code." };
    }
}

function statusBadge(r) {
    if (r.status === 'pending') return { label: "pending", cls: "req-pending" };
    if (r.status === 'rejected') return { label: "rejected", cls: "req-rejected" };
    if (r.payment_status === 'paid') return { label: "paid", cls: "req-approved" };
    if (r.payment_status === 'expired') return { label: "payment time over", cls: "req-rejected" };
    return { label: "waiting for payment", cls: "req-pending" };
}

/* ---------- the refund form ---------- */
function settleBox(r, deposit) {
    const marked = !!r.farmer_returned_at;
    const late = Number(r.late_minutes || 0);

    let info = '';
    if (r.return_by) {
        info += `<div class="req-sub">The equipment is due back by ${esc(r.return_by)}.</div>`;
    }
    if (marked) {
        const color = late > 0 ? '#8a6d1a' : '#1e5f2e';
        info += `<div class="req-sub" style="color:${color};font-weight:600;">The farmer marked it returned on ${esc(r.farmer_returned_at)} (${lateText(late)}).</div>`;
    } else {
        info += `<div class="req-sub">The farmer has not marked the equipment as returned yet.</div>`;
    }

    const stepBtn = "width:42px;height:42px;border:none;border-radius:8px;background:#1e5f2e;color:#fff;font-size:22px;font-weight:700;cursor:pointer;flex-shrink:0;";

    return `
        ${info}
        <div class="settle-box" data-id="${r.id}" data-deposit="${deposit}" data-step="${stepFor(deposit)}" data-name="${esc(r.equipment_name)}"
             style="margin-top:12px;padding:16px;background:#f7faf7;border:1px solid #e0ece0;border-radius:10px;max-width:420px;">
            <div style="font-size:14px;font-weight:700;color:#1e5f2e;margin-bottom:4px;">Equipment came back? Pay the deposit back</div>
            <div style="font-size:13px;color:#555;margin-bottom:12px;">The farmer paid a deposit of <strong>${rupees(deposit)}</strong>.</div>

            <label style="display:block;font-size:13px;font-weight:600;color:#333;margin-bottom:6px;">How much do you give back to the farmer? (₹)</label>
            <div style="display:flex;gap:8px;align-items:center;">
                <button type="button" class="minus-btn" style="${stepBtn}" aria-label="Decrease">−</button>
                <input type="number" class="give-input" min="0" max="${deposit}" step="1" value="${deposit}"
                       style="flex:1;min-width:0;height:42px;text-align:center;font-size:18px;font-weight:700;border:1.5px solid #ccd8cc;border-radius:8px;">
                <button type="button" class="plus-btn" style="${stepBtn}" aria-label="Increase">+</button>
            </div>
            <div style="font-size:13px;color:#555;margin-top:8px;">You keep: <strong class="keep-amount">₹0</strong></div>

            <div class="reason-wrap" style="display:none;margin-top:10px;">
                <label style="display:block;font-size:13px;font-weight:600;color:#333;margin-bottom:6px;">Why are you keeping this money? The farmer will see your answer.</label>
                <input type="text" class="reason-input" placeholder="For example: a broken part, or returned late"
                       style="width:100%;height:42px;padding:0 12px;border:1.5px solid #ccd8cc;border-radius:8px;font-size:14px;">
            </div>

            <div class="settle-error" style="color:#c0392b;font-size:12.5px;font-weight:600;min-height:18px;margin-top:8px;"></div>
            <button type="button" class="pay-back-btn" style="width:100%;padding:12px;border:none;border-radius:8px;background:#1e5f2e;color:#fff;font-size:14px;font-weight:700;cursor:pointer;">Pay back</button>
            <div style="font-size:11.5px;color:#777;margin-top:8px;line-height:1.5;">You pay through Razorpay, just like the farmer did. In test mode no real money moves.</div>
        </div>`;
}

function paymentSection(r) {
    if (r.status !== 'approved') return '';

    if (r.payment_status === 'unpaid') {
        return `<div class="req-sub">Waiting for the farmer to pay${r.pay_by ? ' (before ' + esc(r.pay_by) + ')' : ''}. If they do not, this booking is cancelled and the equipment becomes available again.</div>`;
    }
    if (r.payment_status === 'expired') {
        return `<div class="req-sub">The farmer did not pay in time. The equipment is available again.</div>`;
    }

    // paid
    const deposit = Number(r.deposit_amount);
    const refunded = Number(r.deposit_refund_amount || 0);
    const kept = Math.round((deposit - refunded) * 100) / 100;

    let html = `<div class="req-sub">Paid ${rupees(r.total_amount)}: rent ${rupees(r.rent_amount)} + deposit ${rupees(deposit)}</div>`;

    if (r.deposit_status === 'held') {
        html += settleBox(r, deposit);
    } else if (r.deposit_status === 'refund_due') {
        html += `
            <div class="req-sub" style="color:#8a6d1a;font-weight:600;margin-top:8px;">Your payment was received, but the money has not reached the farmer yet. You will not be charged again.</div>
            <button type="button" class="approve-btn retry-btn" style="margin-top:8px;" data-id="${r.id}">Retry sending to the farmer</button>`;
    } else if (r.deposit_status === 'refunded') {
        html += `<div class="req-sub">You paid back the full deposit of ${rupees(deposit)}.</div>`;
    } else if (r.deposit_status === 'partly_kept') {
        html += `<div class="req-sub">You paid back ${rupees(refunded)} and kept ${rupees(kept)}. Reason: ${esc(r.deposit_note)}</div>`;
    } else if (r.deposit_status === 'kept') {
        html += `<div class="req-sub">You kept the deposit of ${rupees(deposit)}. Reason: ${esc(r.deposit_note)}</div>`;
    }
    return html;
}

/* ---------- paying back through Razorpay ---------- */
function setBoxBusy(box, busy) {
    box.querySelectorAll("button, input").forEach(function(el) { el.disabled = busy; });
}

function showBannerAndReload(type, text) {
    pendingBanner = { type: type, text: text };
    loadOwnerRequests();
}

async function resumeRefund(id) {
    try {
        const response = await fetch(`${API_BASE}/api/payments/${id}/refund-resume`, {
            method: "POST",
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await safeJson(response);
        if (!response.ok) {
            showBannerAndReload("error", data.error || "Could not send the money to the farmer.");
            return;
        }
        showBannerAndReload("success", data.message || "Done. The money is on its way to the farmer.");
    } catch (err) {
        showBannerAndReload("error", "Server error. Please try again.");
    }
}

async function startSettlement(id, giveBack, keep, reason, equipmentName, box, button) {
    const originalText = button.textContent;
    setBoxBusy(box, true);
    button.textContent = "Please wait...";

    function restore() {
        setBoxBusy(box, false);
        button.textContent = originalText;
    }

    try {
        const orderResponse = await fetch(`${API_BASE}/api/payments/${id}/refund-order`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({ give_back: giveBack, reason: reason })
        });
        const order = await safeJson(orderResponse);

        if (!orderResponse.ok) {
            if (order.already_paid) {
                await resumeRefund(id);
                return;
            }
            restore();
            const err = box.querySelector(".settle-error");
            err.textContent = order.error || "Could not start the payment.";
            return;
        }

        // Keeping the whole deposit: nothing to pay, the farmer is told why
        if (order.done) {
            showBannerAndReload("success", "Saved. You kept the whole deposit of " + rupees(keep) + ". The farmer has been told why.");
            return;
        }

        if (typeof Razorpay === "undefined") {
            restore();
            box.querySelector(".settle-error").textContent = "The payment window could not load. Check your internet connection and reload the page.";
            return;
        }

        let finished = false;

        const options = {
            key: order.key_id,
            amount: order.amount,
            currency: order.currency,
            name: "AgriRent",
            description: "Deposit paid back for " + equipmentName,
            order_id: order.order_id,
            prefill: { name: loggedInUser.name, email: loggedInUser.email },
            theme: { color: "#1e5f2e" },
            handler: async function(paymentResponse) {
                finished = true;
                button.textContent = "Confirming your payment...";
                try {
                    const verifyResponse = await fetch(`${API_BASE}/api/payments/${id}/refund-verify`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                        body: JSON.stringify({
                            razorpay_order_id: paymentResponse.razorpay_order_id,
                            razorpay_payment_id: paymentResponse.razorpay_payment_id,
                            razorpay_signature: paymentResponse.razorpay_signature
                        })
                    });
                    const data = await safeJson(verifyResponse);

                    if (!verifyResponse.ok) {
                        showBannerAndReload("error", data.error || "Could not confirm the payment.");
                        return;
                    }

                    let text = "Payment successful. " + rupees(giveBack) + " is on its way back to the farmer through Razorpay.";
                    text += keep > 0
                        ? " The farmer has been told why you kept " + rupees(keep) + "."
                        : " The farmer has been told.";
                    showBannerAndReload("success", text);
                } catch (err) {
                    showBannerAndReload("error", "Server error while confirming. If money was taken, do not pay again. Open this page again and press Retry.");
                }
            },
            modal: {
                ondismiss: function() {
                    if (!finished) restore();
                }
            }
        };

        const razorpayWindow = new Razorpay(options);
        razorpayWindow.on("payment.failed", function(failure) {
            const reasonText = failure && failure.error && failure.error.description ? failure.error.description : "The payment failed.";
            box.querySelector(".settle-error").textContent = reasonText + " You can try again.";
        });
        razorpayWindow.open();
    } catch (err) {
        restore();
        box.querySelector(".settle-error").textContent = "Server error. Please try again.";
    }
}

// Makes one refund form work: the + and - buttons, the live "You keep" line and the reason box
function setupSettleBox(box) {
    const deposit = Number(box.dataset.deposit);
    const step = Number(box.dataset.step);
    const give = box.querySelector(".give-input");
    const keepText = box.querySelector(".keep-amount");
    const reasonWrap = box.querySelector(".reason-wrap");
    const reason = box.querySelector(".reason-input");
    const payBtn = box.querySelector(".pay-back-btn");
    const errorEl = box.querySelector(".settle-error");

    function refresh() {
        const g = clampGive(give.value, deposit);
        const k = round2(deposit - g);
        keepText.textContent = rupees(k);
        reasonWrap.style.display = k > 0 ? "block" : "none";
        payBtn.textContent = payButtonText(g, k);
        errorEl.textContent = "";
    }

    box.querySelector(".minus-btn").addEventListener("click", function() {
        give.value = clampGive(Number(give.value || 0) - step, deposit);
        refresh();
    });
    box.querySelector(".plus-btn").addEventListener("click", function() {
        give.value = clampGive(Number(give.value || 0) + step, deposit);
        refresh();
    });

    // no minus sign, no letters
    give.addEventListener("keydown", function(e) {
        if (["-", "+", "e", "E"].indexOf(e.key) !== -1) e.preventDefault();
    });
    give.addEventListener("input", function() {
        const raw = Number(give.value);
        if (give.value !== "" && (raw < 0 || raw > deposit)) {
            give.value = clampGive(raw, deposit);
        }
        refresh();
    });
    give.addEventListener("change", function() {
        give.value = clampGive(give.value, deposit);
        refresh();
    });

    payBtn.addEventListener("click", function() {
        const g = clampGive(give.value, deposit);
        const k = round2(deposit - g);
        const why = reason.value.trim();

        if (k > 0 && why.length < 5) {
            errorEl.textContent = "Please write why you are keeping " + rupees(k) + " (at least 5 letters). The farmer will see it.";
            reason.focus();
            return;
        }
        if (g <= 0 && !confirm("Keep the whole deposit of " + rupees(deposit) + "? The farmer will be told your reason.")) {
            return;
        }

        startSettlement(box.dataset.id, g, k, why, box.dataset.name, box, payBtn);
    });

    refresh();
}

async function loadOwnerRequests() {
    const container = document.querySelector("#requestsView .equipment-panel");
    try {
        const response = await fetch(`${API_BASE}/api/requests/owner-requests`, {
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await safeJson(response);

        if (!response.ok || !data.requests || data.requests.length === 0) {
            container.innerHTML = `<h2>📋 Rental Requests</h2>${bannerHtml()}<p class="empty-state">${response.ok ? "No requests yet." : esc(data.error || "Could not load requests.")}</p>`;
            return;
        }

        let html = `<h2>📋 Rental Requests</h2>
            ${bannerHtml()}
            <p style="font-size:12px;color:#888;margin:6px 0 14px;">After you approve, the farmer has 24 hours to pay. The farmer's phone number appears here once they have paid.</p>
            <div class="requests-list">`;

        data.requests.forEach(function(r) {
            const dateRangeText = r.start_date && r.end_date
                ? `<div class="req-sub">${esc(r.start_date)} to ${esc(r.end_date)} — ${r.total_days} day${r.total_days > 1 ? 's' : ''}, daily ${RENTAL_HOURS}</div>`
                : '';
            const badge = statusBadge(r);

            html += `
                <div class="request-row">
                    <div class="req-info">
                        <strong>${esc(r.equipment_name)}</strong>
                        <div class="req-sub">Requested by ${esc(r.farmer_name)}${r.farmer_phone ? ' (' + esc(r.farmer_phone) + ')' : ''}</div>
                        ${dateRangeText}
                        ${paymentSection(r)}
                    </div>
                    <div class="req-actions">
                        <span class="req-status ${badge.cls}">${badge.label}</span>
                        ${r.status === 'pending' ? `
                            <button class="approve-btn" data-action="approve" data-id="${r.id}">Approve</button>
                            <button class="reject-btn" data-action="reject" data-id="${r.id}">Reject</button>
                        ` : ''}
                    </div>
                </div>
            `;
        });
        html += `</div>`;
        container.innerHTML = html;

        document.querySelectorAll('button[data-action="approve"]').forEach(function(btn) {
            btn.addEventListener("click", async function() {
                const response = await fetch(`${API_BASE}/api/requests/${btn.dataset.id}/status`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                    body: JSON.stringify({ status: "approved" })
                });
                const data = await safeJson(response);
                if (!response.ok) {
                    alert(data.error || "Could not approve request.");
                }
                loadOwnerRequests();
            });
        });

        document.querySelectorAll('button[data-action="reject"]').forEach(function(btn) {
            btn.addEventListener("click", async function() {
                const response = await fetch(`${API_BASE}/api/requests/${btn.dataset.id}/status`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
                    body: JSON.stringify({ status: "rejected" })
                });
                if (!response.ok) {
                    const data = await safeJson(response);
                    alert(data.error || "Could not reject request.");
                }
                loadOwnerRequests();
            });
        });

        document.querySelectorAll(".settle-box").forEach(setupSettleBox);

        document.querySelectorAll(".retry-btn").forEach(function(btn) {
            btn.addEventListener("click", function() {
                btn.disabled = true;
                btn.textContent = "Please wait...";
                resumeRefund(btn.dataset.id);
            });
        });
    } catch (err) {
        container.innerHTML = `<h2>📋 Rental Requests</h2><p class="empty-state">Could not load requests.</p>`;
    }
}

loadOwnerRequests();