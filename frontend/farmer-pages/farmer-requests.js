/* =====================================================================
   FARMER "MY REQUESTS" PAGE
   Load after: farmer-common.js, farmer-route.js
   - The owner's phone number and the location arrive from the server
     only after the booking has been paid.
   - After paying, the farmer taps "I returned the equipment" when the
     equipment goes back, and the deposit is then settled by the owner.
   ===================================================================== */
function rupees(n) {
    return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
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

function friendlyRequestStatus(r) {
    if (r.status === 'pending') return { label: "Awaiting Owner", cls: "req-pending" };
    if (r.status === 'rejected') return { label: "Rejected", cls: "req-rejected" };
    if (r.payment_status === 'paid') return { label: "Paid", cls: "req-approved" };
    if (r.payment_status === 'expired') return { label: "Payment time over", cls: "req-rejected" };
    return { label: "Approved - payment due", cls: "req-pending" };
}

function paymentLines(r) {
    if (r.status !== 'approved') return '';

    if (r.payment_status === 'unpaid') {
        return r.pay_by
            ? `<span>Pay before ${esc(r.pay_by)} to confirm your booking.</span>`
            : `<span>Pay now to confirm your booking.</span>`;
    }
    if (r.payment_status === 'expired') {
        return `<span>You did not pay in time, so this booking was cancelled.</span>`;
    }

    // paid
    let html = `<span>Paid ${rupees(r.total_amount)} (rent ${rupees(r.rent_amount)} + deposit ${rupees(r.deposit_amount)})</span>`;

    const deposit = Number(r.deposit_amount);
    const refunded = Number(r.deposit_refund_amount || 0);
    const kept = Math.round((deposit - refunded) * 100) / 100;

    if (r.deposit_status === 'held') {
        if (r.return_by) {
            html += `<span>Return the equipment by ${esc(r.return_by)}.</span>`;
        }
        if (r.farmer_returned_at) {
            html += `<span>You marked it returned on ${esc(r.farmer_returned_at)} (${lateText(r.late_minutes)}). The owner will check it and settle your deposit of ${rupees(deposit)}.</span>`;
        } else {
            html += `<span>Your deposit of ${rupees(deposit)} is held until you return the equipment.</span>`;
        }
    } else if (r.deposit_status === 'refund_due') {
        html += `<span>The owner has paid your deposit of ${rupees(deposit)} back. It is being sent to your card or UPI.</span>`;
    } else if (r.deposit_status === 'refunded') {
        html += `<span>Your deposit of ${rupees(deposit)} was paid back in full. It reaches the card or UPI you paid with in about 5-7 working days.</span>`;
    } else if (r.deposit_status === 'partly_kept') {
        html += `<span>The owner kept ${rupees(kept)} of your deposit. ${rupees(refunded)} was refunded. Reason: ${esc(r.deposit_note)}</span>`;
    } else if (r.deposit_status === 'kept') {
        html += `<span>The owner kept your deposit of ${rupees(deposit)}. Reason: ${esc(r.deposit_note)}</span>`;
    }
    return html;
}

async function loadMyRequests() {
    const container = document.getElementById("requestsList");

    try {
        const response = await fetch(`${API_BASE}/api/requests/my-requests`, {
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await response.json();

        if (!response.ok || !data.requests || data.requests.length === 0) {
            container.innerHTML = `<p class="empty-state">Your rental requests will appear here.</p>`;
            return;
        }

        let html = `<div class="requests-list">`;
        data.requests.forEach(function(r) {
            const hasLocation = r.latitude && r.longitude;
            const statusInfo = friendlyRequestStatus(r);
            const needsPayment = r.status === 'approved' && r.payment_status === 'unpaid';
            const canMarkReturned = r.payment_status === 'paid' && r.deposit_status === 'held' && !r.farmer_returned_at;

            const dateRangeText = r.start_date && r.end_date
                ? `<span>${esc(r.start_date)} to ${esc(r.end_date)} (${r.total_days} day${r.total_days > 1 ? 's' : ''}), daily ${RENTAL_HOURS}</span>`
                : '';

            html += `
                <div class="request-card">
                    <div class="request-card-info">
                        <strong>${esc(r.name)}</strong>
                        <span>Owner: ${esc(r.owner_name)}${r.owner_phone ? ' (' + esc(r.owner_phone) + ')' : ''}</span>
                        ${dateRangeText}
                        ${paymentLines(r)}
                    </div>
                    <div>
                        <span class="req-status ${statusInfo.cls}">${statusInfo.label}</span>
                        ${needsPayment ? `<button class="request-btn pay-now-btn" style="padding:8px 14px;" data-id="${r.id}">Pay Now</button>` : ''}
                        ${canMarkReturned ? `<button class="route-btn-card return-btn" data-id="${r.id}">I returned the equipment</button>` : ''}
                        ${r.payment_status === 'paid' && hasLocation ? `<button class="route-btn-card map-btn" data-lat="${r.latitude}" data-lng="${r.longitude}" data-name="${esc(r.name)}">View Location</button>` : ''}
                    </div>
                </div>
            `;
        });
        html += `</div>`;
        container.innerHTML = html;

        document.querySelectorAll("#requestsList .pay-now-btn").forEach(function(btn) {
            btn.addEventListener("click", function() {
                window.location.href = "farmer-booking.html?id=" + encodeURIComponent(btn.dataset.id);
            });
        });

        document.querySelectorAll("#requestsList .return-btn").forEach(function(btn) {
            btn.addEventListener("click", async function() {
                if (!confirm("Have you given the equipment back to the owner? The owner will be told the time and will then settle your deposit.")) return;

                btn.disabled = true;
                try {
                    const response = await fetch(`${API_BASE}/api/payments/${btn.dataset.id}/mark-returned`, {
                        method: "PUT",
                        headers: { "Authorization": "Bearer " + token }
                    });
                    const data = await response.json();
                    if (!response.ok) {
                        alert(data.error || "Could not mark the equipment as returned.");
                    }
                } catch (err) {
                    alert("Server error. Please try again.");
                }
                loadMyRequests();
            });
        });

        document.querySelectorAll("#requestsList .map-btn").forEach(function(btn) {
            btn.addEventListener("click", function() {
                openRouteModal(parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lng), btn.dataset.name);
            });
        });

    } catch (err) {
        container.innerHTML = `<p class="empty-state">Could not load requests.</p>`;
    }
}

loadMyRequests();