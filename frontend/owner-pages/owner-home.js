/* =====================================================================
   OWNER HOME PAGE: my equipment + add new equipment (with email OTP check)
   Load after: owner-common.js (and the Mapbox files)
   ===================================================================== */
const categoryIcons = {
    "Tractor": "🚜", "Rotavator": "🧑‍🌾", "Harvester": "🌾",
    "Power Tiller": "🔧", "Water Pump": "💧", "Sprayer": "🧴"
};

let selectedImageFile = null;
let allEquipment = [];
let ownerIsVerified = false;

/* =====================================================================
   PHOTO UPLOAD (one photo per equipment)
   ===================================================================== */
const uploadBox = document.getElementById("uploadBox");
const fileInput = document.getElementById("equipImage");
const uploadPrompt = document.getElementById("uploadPrompt");
const imagePreview = document.getElementById("imagePreview");

uploadBox.addEventListener("click", function() {
    fileInput.click();
});

fileInput.addEventListener("change", function() {
    const file = fileInput.files[0];
    if (!file) return;
    selectedImageFile = file;
    const reader = new FileReader();
    reader.onload = function(e) {
        imagePreview.src = e.target.result;
        imagePreview.classList.remove("hidden");
        uploadPrompt.classList.add("hidden");
    };
    reader.readAsDataURL(file);
});

/* =====================================================================
   EQUIPMENT LOCATION MAP (Mapbox GL)
   ===================================================================== */
let addEquipMap, addEquipMarker;

function initAddEquipMap() {
    addEquipMap = new mapboxgl.Map({
        container: 'addEquipMap',
        style: 'mapbox://styles/mapbox/streets-v12',
        center: [78.9629, 20.5937],
        zoom: 4
    });

    addEquipMap.addControl(new mapboxgl.NavigationControl());

    addEquipMap.on('click', function(e) {
        setEquipLocation(e.lngLat.lat, e.lngLat.lng, "pin");
    });

    centreMapUsingIP();
}

function setEquipLocation(lat, lng, source, options) {
    options = options || {};

    document.getElementById("equipLatitude").value = lat;
    document.getElementById("equipLongitude").value = lng;
    document.getElementById("coordDisplay").textContent =
        "Selected: " + lat.toFixed(5) + ", " + lng.toFixed(5);

    if (addEquipMarker) {
        addEquipMarker.setLngLat([lng, lat]);
    } else {
        addEquipMarker = new mapboxgl.Marker({ draggable: true, color: "#1e5f2e" })
            .setLngLat([lng, lat])
            .addTo(addEquipMap);

        addEquipMarker.on('dragend', function() {
            const pos = addEquipMarker.getLngLat();
            setEquipLocation(pos.lat, pos.lng, "pin");
        });
    }

    addEquipMap.flyTo({ center: [lng, lat], zoom: options.zoom || 14 });

    const statusEl = document.getElementById("equipLocStatus");
    if (source === "search") {
        statusEl.textContent = "📍 Pin placed at: " + (options.label || "searched place") + ". Drag the pin to fine-tune.";
    } else if (source === "ip") {
        statusEl.textContent = "📍 Pin placed at your approximate IP location (" + (options.label || "unknown") + "). Search or drag the pin to correct it.";
    } else {
        statusEl.textContent = "📍 Pin placed on the map. Drag it to fine-tune.";
    }
}

function resetAddEquipMap() {
    if (addEquipMarker) {
        addEquipMarker.remove();
        addEquipMarker = null;
    }
    document.getElementById("equipLatitude").value = "";
    document.getElementById("equipLongitude").value = "";
    document.getElementById("coordDisplay").textContent = "No location selected";
    hideLocSuggestions();
}

/* ---------- IP LOCATION ---------- */
let ipLocationResult = null;

async function getLocationByIP() {
    try {
        const res = await fetch("https://ipwho.is/");
        const data = await res.json();
        if (data.success) {
            return { lat: data.latitude, lng: data.longitude, label: [data.city, data.region].filter(Boolean).join(", ") };
        }
    } catch (e) {}

    try {
        const res = await fetch("https://ipapi.co/json/");
        const data = await res.json();
        if (data.latitude && data.longitude) {
            return { lat: data.latitude, lng: data.longitude, label: [data.city, data.region].filter(Boolean).join(", ") };
        }
    } catch (e) {}

    return null;
}

async function centreMapUsingIP() {
    const statusEl = document.getElementById("equipLocStatus");
    statusEl.textContent = "📍 Finding your approximate area from your internet connection (IP)...";

    ipLocationResult = await getLocationByIP();

    if (!ipLocationResult) {
        statusEl.textContent = "📍 Could not detect your area from IP. Type a place in the search box or click the map.";
        return;
    }

    addEquipMap.flyTo({ center: [ipLocationResult.lng, ipLocationResult.lat], zoom: 11 });

    statusEl.textContent = "📍 Map centred using your IP address: " + (ipLocationResult.label || "unknown") +
        ". This is only approximate. Search the exact place or click the map to place the pin.";
}

document.getElementById("useIpBtn").addEventListener("click", async function() {
    if (!ipLocationResult) {
        document.getElementById("equipLocStatus").textContent = "📍 Finding your approximate area...";
        ipLocationResult = await getLocationByIP();
    }
    if (!ipLocationResult) {
        document.getElementById("equipLocStatus").textContent = "📍 Could not detect your area from IP. Type a place or click the map.";
        return;
    }
    setEquipLocation(ipLocationResult.lat, ipLocationResult.lng, "ip", { label: ipLocationResult.label, zoom: 12 });
});

/* ---------- SEARCH BY PLACE NAME (Mapbox Geocoding) ---------- */
const locSearchInput = document.getElementById("locSearchInput");
const locSuggestions = document.getElementById("locSuggestions");

document.getElementById("locSearchBtn").addEventListener("click", searchEquipPlace);

locSearchInput.addEventListener("keydown", function(e) {
    if (e.key === "Enter") {
        e.preventDefault();
        searchEquipPlace();
    }
});

document.addEventListener("click", function(e) {
    if (!e.target.closest(".loc-search-wrap")) {
        hideLocSuggestions();
    }
});

function hideLocSuggestions() {
    locSuggestions.classList.add("hidden");
    locSuggestions.innerHTML = "";
}

function chooseEquipPlace(feature) {
    const [lng, lat] = feature.center;
    const label = feature.place_name;
    locSearchInput.value = label;
    setEquipLocation(lat, lng, "search", { label: label, zoom: 15 });
}

function showLocSuggestions(features) {
    locSuggestions.innerHTML = "";
    features.forEach(function(f) {
        const item = document.createElement("div");
        item.className = "loc-suggestion-item";
        item.textContent = f.place_name;
        item.addEventListener("click", function() {
            hideLocSuggestions();
            chooseEquipPlace(f);
        });
        locSuggestions.appendChild(item);
    });
    locSuggestions.classList.remove("hidden");
}

async function searchEquipPlace() {
    const query = locSearchInput.value.trim();
    const statusEl = document.getElementById("equipLocStatus");
    hideLocSuggestions();
    if (!query) return;

    statusEl.textContent = "📍 Searching...";

    try {
        const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?country=in&access_token=${MAPBOX_TOKEN}`;
        const response = await fetch(url);
        const data = await response.json();

        if (!data.features || data.features.length === 0) {
            statusEl.textContent = "📍 Place not found. Try another spelling or click the map.";
            return;
        }

        if (data.features.length === 1) {
            chooseEquipPlace(data.features[0]);
            return;
        }

        showLocSuggestions(data.features);
        statusEl.textContent = "📍 Several places match. Pick the correct one from the list.";
    } catch (err) {
        statusEl.textContent = "📍 Could not search right now. Check your internet connection.";
    }
}

/* =====================================================================
   EMAIL OTP VERIFICATION (needed once, before the first equipment)
   ===================================================================== */
let otpResendInterval = null;

function showVerifiedState() {
    ownerIsVerified = true;
    if (otpResendInterval) clearInterval(otpResendInterval);
    document.getElementById("verificationSection").classList.add("hidden");
    document.getElementById("verifiedNotice").classList.remove("hidden");
}

async function loadOwnerVerificationState() {
    const data = await getOwnerProfile(true);
    if (!data) return;
    ownerIsVerified = !!data.isVerified;
    document.getElementById("verificationSection").classList.toggle("hidden", ownerIsVerified);
    document.getElementById("verifiedNotice").classList.toggle("hidden", !ownerIsVerified);
}

function startOtpCooldown(seconds) {
    const resendBtn = document.getElementById("resendOtpBtn");
    const timerText = document.getElementById("otpTimerText");
    let remaining = seconds;

    resendBtn.disabled = true;
    if (otpResendInterval) clearInterval(otpResendInterval);

    function tick() {
        timerText.textContent = `You can resend the code in ${remaining}s. The code expires in 10 minutes.`;
        remaining--;
        if (remaining < 0) {
            clearInterval(otpResendInterval);
            resendBtn.disabled = false;
            timerText.textContent = "The code expires 10 minutes after it was sent.";
        }
    }
    tick();
    otpResendInterval = setInterval(tick, 1000);
}

async function requestOtp(isResend) {
    const sendBtn = document.getElementById("sendOtpBtn");
    const resendBtn = document.getElementById("resendOtpBtn");
    const message = document.getElementById("otpMessage");
    const triggerBtn = isResend ? resendBtn : sendBtn;

    triggerBtn.disabled = true;
    const originalText = triggerBtn.textContent;
    triggerBtn.textContent = "Sending...";
    message.textContent = "";

    try {
        const response = await fetch(`${API_BASE}/api/verification/send-otp`, {
            method: "POST",
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await response.json();

        if (data.alreadyVerified) {
            showVerifiedState();
            return;
        }

        if (!response.ok) {
            message.textContent = data.error || "Could not send the code.";
            message.className = "message error";
            triggerBtn.textContent = originalText;
            triggerBtn.disabled = false;
            return;
        }

        document.getElementById("otpInputRow").classList.remove("hidden");
        sendBtn.textContent = "✅ Code sent — check your email";
        message.textContent = data.message || "OTP sent. Check your email (and spam folder).";
        message.className = "message success";

        startOtpCooldown(60);
        resendBtn.textContent = "🔁 Resend OTP";
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
        triggerBtn.textContent = originalText;
        triggerBtn.disabled = false;
    }
}

document.getElementById("sendOtpBtn").addEventListener("click", function() {
    requestOtp(false);
});

document.getElementById("resendOtpBtn").addEventListener("click", function() {
    requestOtp(true);
});

document.getElementById("verifyOtpBtn").addEventListener("click", async function() {
    const otp = document.getElementById("otpInput").value.trim();
    const message = document.getElementById("otpMessage");

    if (!otp) {
        message.textContent = "Please enter the code.";
        message.className = "message error";
        return;
    }

    try {
        const response = await fetch(`${API_BASE}/api/verification/verify-otp`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({ otp: otp })
        });
        const data = await response.json();

        if (!response.ok) {
            message.textContent = data.error || "Could not verify the code.";
            message.className = "message error";
            return;
        }

        message.textContent = data.message || "Email verified successfully!";
        message.className = "message success";
        setTimeout(showVerifiedState, 900);
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});

/* =====================================================================
   ADD EQUIPMENT FORM
   ===================================================================== */
document.getElementById("addEquipmentForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const name = document.getElementById("equipName").value.trim();
    const category = document.getElementById("equipCategory").value;
    const price = document.getElementById("equipPrice").value;
    const availability = document.getElementById("equipAvailability").value;
    const operator = document.getElementById("equipOperator").value;
    const latitude = document.getElementById("equipLatitude").value;
    const longitude = document.getElementById("equipLongitude").value;
    const message = document.getElementById("addMessage");

    if (!ownerIsVerified) {
        message.textContent = "Please verify your email with the OTP code before adding equipment.";
        message.className = "message error";
        return;
    }

    if (!name || !category || !price) {
        message.textContent = "Please fill in all required fields.";
        message.className = "message error";
        return;
    }
    if (!latitude || !longitude) {
        message.textContent = "Please search a place or click the map to set the equipment location.";
        message.className = "message error";
        return;
    }

    const formData = new FormData();
    formData.append("name", name);
    formData.append("category", category);
    formData.append("price_per_day", price);
    formData.append("availability", availability);
    formData.append("operator_facility", operator);
    formData.append("latitude", latitude);
    formData.append("longitude", longitude);

    if (selectedImageFile) {
        formData.append("image", selectedImageFile);
    }

    try {
        const response = await fetch(`${API_BASE}/api/equipment/add`, {
            method: "POST",
            headers: { "Authorization": "Bearer " + token },
            body: formData
        });
        const data = await response.json();

        if (!response.ok) {
            message.textContent = data.error || "Failed to add equipment.";
            message.className = "message error";
            return;
        }

        message.textContent = "Equipment added! Farmers can see it now.";
        message.className = "message success";

        document.getElementById("addEquipmentForm").reset();
        imagePreview.classList.add("hidden");
        uploadPrompt.classList.remove("hidden");
        selectedImageFile = null;
        resetAddEquipMap();
        centreMapUsingIP();

        loadMyEquipment();

    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});

/* =====================================================================
   MY EQUIPMENT LIST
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

        const isAvailable = item.availability === "Available";
        const isRejected = item.status === "rejected";
        const statusLabel = isRejected ? "Rejected" : (isAvailable ? "Available" : "Not Available");
        const statusClass = (isRejected || !isAvailable) ? "unavailable" : "";

        card.innerHTML = `
            <div class="card-photo">
                ${photoHTML}
                <span class="status-badge ${statusClass}">${statusLabel}</span>
            </div>
            <div class="card-body">
                <h4>${esc(item.name)}</h4>
                <div class="card-price">₹${esc(item.price_per_day)}/day</div>
                <div class="card-actions">
                    ${!isRejected ? `<button class="toggle-btn" data-id="${item.id}">${isAvailable ? 'Mark Unavailable' : 'Mark Available'}</button>` : ''}
                    <button class="delete-btn" data-id="${item.id}">Delete</button>
                </div>
            </div>
        `;
        grid.appendChild(card);
    });

    document.querySelectorAll(".toggle-btn").forEach(function(btn) {
        btn.addEventListener("click", async function() {
            await fetch(`${API_BASE}/api/equipment/${btn.dataset.id}/toggle`, {
                method: "PUT",
                headers: { "Authorization": "Bearer " + token }
            });
            loadMyEquipment();
        });
    });

    document.querySelectorAll(".delete-btn").forEach(function(btn) {
        btn.addEventListener("click", async function() {
            if (!confirm("Delete this equipment?")) return;
            const response = await fetch(`${API_BASE}/api/equipment/${btn.dataset.id}`, {
                method: "DELETE",
                headers: { "Authorization": "Bearer " + token }
            });
            if (!response.ok) {
                const data = await response.json();
                alert(data.error || "Could not delete this equipment.");
            }
            loadMyEquipment();
        });
    });
}

async function loadMyEquipment() {
    const emptyState = document.getElementById("emptyState");
    try {
        const response = await fetch(`${API_BASE}/api/equipment/my-equipment`, {
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await response.json();

        if (!response.ok || !data.equipment || data.equipment.length === 0) {
            allEquipment = [];
            document.getElementById("equipmentGrid").innerHTML = "";
            emptyState.textContent = "You haven't added any equipment yet. Use the form to add your first one.";
            emptyState.classList.remove("hidden");
            document.getElementById("statTotal").textContent = 0;
            document.getElementById("statAvailable").textContent = 0;
            document.getElementById("statUnavailable").textContent = 0;
            return;
        }

        allEquipment = data.equipment;
        document.getElementById("statTotal").textContent = data.stats.total;
        document.getElementById("statAvailable").textContent = data.stats.available;
        document.getElementById("statUnavailable").textContent = data.stats.unavailable;
        renderEquipment(allEquipment);
    } catch (err) {
        emptyState.textContent = "Could not load equipment.";
        emptyState.classList.remove("hidden");
    }
}

document.getElementById("ownerSearchInput").addEventListener("input", function() {
    const term = this.value.trim().toLowerCase();
    if (!term) { renderEquipment(allEquipment); return; }
    const filtered = allEquipment.filter(function(item) {
        return item.name.toLowerCase().includes(term) || item.category.toLowerCase().includes(term);
    });
    renderEquipment(filtered);
});

/* =====================================================================
   START
   ===================================================================== */
initAddEquipMap();
loadMyEquipment();
loadOwnerVerificationState();