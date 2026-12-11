const API_BASE = "http://localhost:5000";

/* =====================================================================
   SHARED BY ALL OWNER PAGES (home, profile, rental requests)
   Load this file FIRST on every owner page.
   ===================================================================== */

// ---------- AUTH GUARD ----------
(function() {
    const user = JSON.parse(localStorage.getItem("loggedInUser") || "null");
    const t = localStorage.getItem("token");
    if (!user || user.user_type !== "owner" || !t) {
        window.location.replace("../index.html");
    }
})();

window.addEventListener("pageshow", function(event) {
    const user = JSON.parse(localStorage.getItem("loggedInUser") || "null");
    const t = localStorage.getItem("token");
    if (event.persisted || !user || !t) {
        if (!user || user.user_type !== "owner" || !t) {
            window.location.replace("../index.html");
        }
    }
});

const loggedInUser = JSON.parse(localStorage.getItem("loggedInUser"));
const token = localStorage.getItem("token");

document.getElementById("ownerName").textContent = loggedInUser.name;
const ownerNameHeroEl = document.getElementById("ownerNameHero");
if (ownerNameHeroEl) ownerNameHeroEl.textContent = loggedInUser.name;

document.getElementById("logoutBtn").addEventListener("click", function() {
    localStorage.removeItem("token");
    localStorage.removeItem("loggedInUser");
    window.location.replace("../index.html");
});

// ---------- SIDEBAR: each item opens its own page (the address in the browser changes) ----------
document.querySelectorAll(".nav-item[data-href]").forEach(function(item) {
    item.addEventListener("click", function() {
        window.location.href = item.dataset.href;
    });
});

// Every rental day runs between these hours (change here if the timing changes)
const RENTAL_HOURS = "8:00 AM to 6:00 PM";

// Prevents odd characters in names from breaking the page
function esc(value) {
    return String(value == null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// ---------- THE OWNER'S PROFILE (fetched once per page, reused) ----------
let cachedProfile = null;

async function getOwnerProfile(forceReload) {
    if (cachedProfile && !forceReload) return cachedProfile;
    try {
        const response = await fetch(`${API_BASE}/api/equipment/my-profile`, {
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await response.json();
        if (response.ok) {
            cachedProfile = data;
            return data;
        }
    } catch (err) {}
    return null;
}

/* =====================================================================
   NOTIFICATIONS
   ===================================================================== */
async function loadNotifications() {
    try {
        const response = await fetch(`${API_BASE}/api/notifications`, {
            headers: { "Authorization": "Bearer " + token }
        });
        const data = await response.json();

        const badge = document.getElementById("notificationBadge");
        if (data.unreadCount > 0) {
            badge.textContent = data.unreadCount > 9 ? "9+" : data.unreadCount;
            badge.classList.remove("hidden");
        } else {
            badge.classList.add("hidden");
        }

        const dropdown = document.getElementById("notificationDropdown");
        if (data.notifications.length === 0) {
            dropdown.innerHTML = `<div class="notification-empty">No notifications yet.</div>`;
        } else {
            dropdown.innerHTML = data.notifications.map(function(n) {
                const time = new Date(n.created_at).toLocaleString();
                return `<div class="notification-item"><div>${esc(n.message)}</div><div style="color:#999;font-size:10.5px;margin-top:3px;">${time}</div></div>`;
            }).join("");
        }
    } catch (err) {
        console.error("Could not load notifications");
    }
}

document.getElementById("notificationBell").addEventListener("click", async function() {
    const dropdown = document.getElementById("notificationDropdown");
    dropdown.classList.toggle("hidden");
    if (!dropdown.classList.contains("hidden")) {
        await fetch(`${API_BASE}/api/notifications/mark-read`, {
            method: "PUT",
            headers: { "Authorization": "Bearer " + token }
        });
        document.getElementById("notificationBadge").classList.add("hidden");
    }
});

document.addEventListener("click", function(e) {
    const wrap = document.querySelector(".notification-wrap");
    if (wrap && !wrap.contains(e.target)) {
        document.getElementById("notificationDropdown").classList.add("hidden");
    }
});

setInterval(loadNotifications, 15000);

loadNotifications();