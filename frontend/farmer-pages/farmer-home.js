/* =====================================================================
   FARMER HOME PAGE: equipment list + booking
   Load after: farmer-common.js
   ===================================================================== */
const categoryIcons = {
    "Tractor": "🚜", "Rotavator": "🧑‍🌾", "Harvester": "🌾",
    "Power Tiller": "🔧", "Water Pump": "💧", "Sprayer": "🧴"
};


let allEquipment = [];

/* =====================================================================
   EQUIPMENT LIST
   ===================================================================== */
function renderEquipment(list) {
    const grid = document.getElementById("equipmentGrid");
    const emptyState = document.getElementById("emptyState");

    grid.innerHTML = "";

    if (list.length === 0) {
        emptyState.classList.remove("hidden");
        emptyState.textContent = "No equipment matches your search.";
        return;
    }

    emptyState.classList.add("hidden");

    list.forEach(function(item) {
        const card = document.createElement("div");
        card.className = "equipment-card";

        const photoHTML = item.image_path
            ? `<img src="${API_BASE}${esc(item.image_path)}" alt="${esc(item.name)}">`
            : (categoryIcons[item.category] || "🔧");

        card.innerHTML = `
            <div class="card-photo">
                ${photoHTML}
                <span class="status-badge">${esc(item.availability)}</span>
            </div>
            <div class="card-body">
                <h4>${esc(item.name)}</h4>
                <div class="card-price">₹${esc(item.price_per_day)}/day</div>
                <div class="card-owner">
                    <span>Owner: ${esc(item.owner_name)}</span>
                    <span>${esc(item.village || '')}${item.village ? ', ' : ''}${esc(item.taluk || '')}</span>
                </div>
                <div class="card-actions-row">
                    <button class="request-btn" data-id="${item.id}">Request</button>
                </div>
            </div>
        `;
        grid.appendChild(card);
    });

    document.querySelectorAll(".request-btn").forEach(function(btn) {
        btn.addEventListener("click", function() {
            openBookingModal(btn.dataset.id);
        });
    });
}

async function loadAvailableEquipment() {
    const emptyState = document.getElementById("emptyState");

    try {
        const response = await fetch(`${API_BASE}/api/equipment/browse`, {
            headers: { "Authorization": "Bearer " + token }
        });

        const text = await response.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            throw new Error("Server did not return JSON (status " + response.status + ")");
        }

        if (!response.ok) {
            throw new Error(data.error || ("Server error " + response.status));
        }

        const list = data.equipment || [];
        if (list.length === 0) {
            allEquipment = [];
            document.getElementById("equipmentGrid").innerHTML = "";
            emptyState.textContent = "No equipment is available for rent right now. Check back later.";
            emptyState.classList.remove("hidden");
            return;
        }

        allEquipment = list;
        renderEquipment(allEquipment);
    } catch (err) {
        console.error("Load equipment failed:", err);
        emptyState.textContent = "Could not load equipment: " + err.message;
        emptyState.classList.remove("hidden");
    }
}

document.getElementById("farmerSearchInput").addEventListener("input", function() {
    const term = this.value.trim().toLowerCase();
    let filtered = allEquipment;
    if (term) {
        filtered = allEquipment.filter(function(item) {
            return item.name.toLowerCase().includes(term) || item.category.toLowerCase().includes(term);
        });
    }
    renderEquipment(filtered);
});

/* =====================================================================
   BOOKING MODAL — calendar date selection + OTP-confirmed request
   ===================================================================== */
let bookingEquipmentId = null;
let calViewYear, calViewMonth;
let selectedStartDate = null;
let selectedEndDate = null;
let bookingResendInterval = null;

// Puts the OTP step back to its starting state (buttons enabled, fields empty)
function resetBookingOtpUI() {
    if (bookingResendInterval) {
        clearInterval(bookingResendInterval);
        bookingResendInterval = null;
    }

    const sendBtn = document.getElementById("sendBookingOtpBtn");
    const resendBtn = document.getElementById("resendBookingOtpBtn");
    const message = document.getElementById("bookingOtpMessage");

    sendBtn.disabled = false;
    sendBtn.classList.remove("hidden");
    sendBtn.textContent = "📧 Send verification code to my email";

    resendBtn.disabled = false;
    resendBtn.textContent = "🔁 Resend";

    document.getElementById("bookingOtpInput").value = "";
    document.getElementById("bookingOtpInputRow").classList.add("hidden");
    document.getElementById("bookingOtpTimerText").textContent = "";
    message.textContent = "";
    message.className = "message";
}

function openBookingModal(equipmentId) {
    bookingEquipmentId = equipmentId;
    selectedStartDate = null;
    selectedEndDate = null;
    resetBookingOtpUI();

    const today = new Date();
    calViewYear = today.getFullYear();
    calViewMonth = today.getMonth();

    document.getElementById("bookingModal").classList.remove("hidden");
    document.getElementById("bookingStepDates").classList.remove("hidden");
    document.getElementById("bookingStepOtp").classList.add("hidden");
    document.getElementById("continueToOtpBtn").disabled = true;
    document.getElementById("selectedDatesText").textContent = "Select a start date, then an end date.";
    document.getElementById("totalDaysText").textContent = "";
    document.getElementById("bookingDateMessage").textContent = "";

    renderCalendar();
}

document.getElementById("closeBookingModal").addEventListener("click", function() {
    document.getElementById("bookingModal").classList.add("hidden");
    resetBookingOtpUI();
});

function pad2(n) { return n < 10 ? "0" + n : "" + n; }
function toDateStr(y, m, d) { return y + "-" + pad2(m + 1) + "-" + pad2(d); }

function renderCalendar() {
    const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    document.getElementById("calMonthLabel").textContent = monthNames[calViewMonth] + " " + calViewYear;

    const grid = document.getElementById("calendarGrid");
    grid.innerHTML = "";

    const firstDay = new Date(calViewYear, calViewMonth, 1).getDay();
    const daysInMonth = new Date(calViewYear, calViewMonth + 1, 0).getDate();

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (let i = 0; i < firstDay; i++) {
        const empty = document.createElement("div");
        empty.className = "cal-day empty";
        grid.appendChild(empty);
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const cell = document.createElement("div");
        cell.className = "cal-day";
        cell.textContent = d;

        const cellDate = new Date(calViewYear, calViewMonth, d);
        cellDate.setHours(0, 0, 0, 0);
        const dateStr = toDateStr(calViewYear, calViewMonth, d);

        if (cellDate < today) {
            cell.classList.add("past");
        } else {
            cell.addEventListener("click", function() {
                handleDateClick(dateStr);
            });
        }

        if (dateStr === selectedStartDate) cell.classList.add("selected-start");
        if (dateStr === selectedEndDate) cell.classList.add("selected-end");
        if (selectedStartDate && selectedEndDate && dateStr > selectedStartDate && dateStr < selectedEndDate) {
            cell.classList.add("in-range");
        }

        grid.appendChild(cell);
    }
}

function handleDateClick(dateStr) {
    if (!selectedStartDate || (selectedStartDate && selectedEndDate)) {
        selectedStartDate = dateStr;
        selectedEndDate = null;
    } else {
        if (dateStr < selectedStartDate) {
            selectedEndDate = selectedStartDate;
            selectedStartDate = dateStr;
        } else {
            selectedEndDate = dateStr;
        }
    }

    renderCalendar();
    updateBookingSummary();
}

function updateBookingSummary() {
    const textEl = document.getElementById("selectedDatesText");
    const daysEl = document.getElementById("totalDaysText");
    const continueBtn = document.getElementById("continueToOtpBtn");

    if (selectedStartDate && !selectedEndDate) {
        textEl.textContent = "Start date: " + selectedStartDate + ". Now select an end date.";
        daysEl.textContent = "";
        continueBtn.disabled = true;
    } else if (selectedStartDate && selectedEndDate) {
        const start = new Date(selectedStartDate);
        const end = new Date(selectedEndDate);
        const totalDays = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

        textEl.textContent = "From " + selectedStartDate + " to " + selectedEndDate;
        daysEl.textContent = "Total: " + totalDays + " day" + (totalDays > 1 ? "s" : "") +
            " • Each day: " + RENTAL_HOURS;
        continueBtn.disabled = false;
    } else {
        textEl.textContent = "Select a start date, then an end date.";
        daysEl.textContent = "";
        continueBtn.disabled = true;
    }
}

document.getElementById("calPrevBtn").addEventListener("click", function() {
    calViewMonth--;
    if (calViewMonth < 0) { calViewMonth = 11; calViewYear--; }
    renderCalendar();
});

document.getElementById("calNextBtn").addEventListener("click", function() {
    calViewMonth++;
    if (calViewMonth > 11) { calViewMonth = 0; calViewYear++; }
    renderCalendar();
});

document.getElementById("continueToOtpBtn").addEventListener("click", function() {
    const start = new Date(selectedStartDate);
    const end = new Date(selectedEndDate);
    const totalDays = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

    document.getElementById("bookingSummaryRecap").innerHTML =
        "<strong>Dates:</strong> " + selectedStartDate + " to " + selectedEndDate + "<br>" +
        "<strong>Total days:</strong> " + totalDays + "<br>" +
        "<strong>Timing:</strong> every day, " + RENTAL_HOURS + "<br>" +
        "<span style='font-size:12px;color:#777;'>Pick up in the morning of the first day and return by the evening of the last day.</span>";

    document.getElementById("bookingStepDates").classList.add("hidden");
    document.getElementById("bookingStepOtp").classList.remove("hidden");
    resetBookingOtpUI();
});

document.getElementById("backToDatesBtn").addEventListener("click", function() {
    document.getElementById("bookingStepOtp").classList.add("hidden");
    document.getElementById("bookingStepDates").classList.remove("hidden");
    resetBookingOtpUI();
});

function startBookingResendCooldown(seconds) {
    const resendBtn = document.getElementById("resendBookingOtpBtn");
    const timerText = document.getElementById("bookingOtpTimerText");
    let remaining = seconds;

    resendBtn.disabled = true;
    if (bookingResendInterval) clearInterval(bookingResendInterval);

    function tick() {
        timerText.textContent = `You can resend the code in ${remaining}s. The code expires in 10 minutes.`;
        remaining--;
        if (remaining < 0) {
            clearInterval(bookingResendInterval);
            resendBtn.disabled = false;
            timerText.textContent = "The code expires 10 minutes after it was sent.";
        }
    }
    tick();
    bookingResendInterval = setInterval(tick, 1000);
}

async function requestBookingOtp(isResend) {
    const sendBtn = document.getElementById("sendBookingOtpBtn");
    const resendBtn = document.getElementById("resendBookingOtpBtn");
    const message = document.getElementById("bookingOtpMessage");
    const triggerBtn = isResend ? resendBtn : sendBtn;

    triggerBtn.disabled = true;
    const originalText = triggerBtn.textContent;
    triggerBtn.textContent = "Sending...";
    message.textContent = "";

    try {
        const response = await fetch(`${API_BASE}/api/requests/send-booking-otp`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({
                equipment_id: bookingEquipmentId,
                start_date: selectedStartDate,
                end_date: selectedEndDate
            })
        });
        const data = await response.json();

        if (!response.ok) {
            message.textContent = data.error || "Could not send OTP.";
            message.className = "message error";
            triggerBtn.textContent = originalText;
            triggerBtn.disabled = false;
            return;
        }

        document.getElementById("bookingOtpInputRow").classList.remove("hidden");
        sendBtn.textContent = "✅ Code sent — check your email";
        message.textContent = data.message || "OTP sent. Check your email (and spam folder).";
        message.className = "message success";

        startBookingResendCooldown(60);
        resendBtn.textContent = "🔁 Resend";
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
        triggerBtn.textContent = originalText;
        triggerBtn.disabled = false;
    }
}

document.getElementById("sendBookingOtpBtn").addEventListener("click", function() {
    requestBookingOtp(false);
});

document.getElementById("resendBookingOtpBtn").addEventListener("click", function() {
    requestBookingOtp(true);
});

document.getElementById("verifyBookingOtpBtn").addEventListener("click", async function() {
    const otp = document.getElementById("bookingOtpInput").value.trim();
    const message = document.getElementById("bookingOtpMessage");

    if (!otp) {
        message.textContent = "Please enter the code.";
        message.className = "message error";
        return;
    }

    const start = new Date(selectedStartDate);
    const end = new Date(selectedEndDate);
    const totalDays = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;

    try {
        const response = await fetch(`${API_BASE}/api/requests/verify-and-send`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({
                equipment_id: bookingEquipmentId,
                start_date: selectedStartDate,
                end_date: selectedEndDate,
                total_days: totalDays,
                otp: otp
            })
        });
        const data = await response.json();

        if (!response.ok) {
            message.textContent = data.error || "Could not send request.";
            message.className = "message error";
            return;
        }

        message.textContent = "Request sent to the owner!";
        message.className = "message success";

        if (bookingResendInterval) clearInterval(bookingResendInterval);

        setTimeout(function() {
            document.getElementById("bookingModal").classList.add("hidden");
            loadAvailableEquipment();
        }, 1500);

    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});


/* =====================================================================
   START
   ===================================================================== */
loadAvailableEquipment();