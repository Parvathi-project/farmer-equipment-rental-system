/* =====================================================================
   FARMER PROFILE PAGE (view + edit)
   Load after: farmer-common.js
   ===================================================================== */
let currentProfileData = {};

async function loadFarmerProfile() {
    const data = await getFarmerProfile(true);
    if (!data) {
        console.error("Could not load profile");
        return;
    }
    currentProfileData = data;
    document.getElementById("pName").textContent = data.name;
    document.getElementById("pPhone").textContent = data.phone;
    document.getElementById("pEmail").textContent = data.email;
    document.getElementById("pDistrict").textContent = data.district || "-";
    document.getElementById("pTaluk").textContent = data.taluk || "-";
    document.getElementById("pVillage").textContent = data.village || "-";
    document.getElementById("pType").textContent = data.user_type;
}

document.getElementById("editProfileBtn").addEventListener("click", function() {
    document.getElementById("editName").value = currentProfileData.name || "";
    document.getElementById("editPhone").value = currentProfileData.phone || "";
    document.getElementById("editDistrict").value = currentProfileData.district || "";
    document.getElementById("editTaluk").value = currentProfileData.taluk || "";
    document.getElementById("editVillage").value = currentProfileData.village || "";
    document.getElementById("profileDisplay").classList.add("hidden");
    document.getElementById("editProfileForm").classList.remove("hidden");
});

document.getElementById("cancelEditBtn").addEventListener("click", function() {
    document.getElementById("editProfileForm").classList.add("hidden");
    document.getElementById("profileDisplay").classList.remove("hidden");
});

document.getElementById("editProfileForm").addEventListener("submit", async function(e) {
    e.preventDefault();
    const message = document.getElementById("editProfileMessage");
    const payload = {
        name: document.getElementById("editName").value.trim(),
        phone: document.getElementById("editPhone").value.trim(),
        district: document.getElementById("editDistrict").value.trim(),
        taluk: document.getElementById("editTaluk").value.trim(),
        village: document.getElementById("editVillage").value.trim()
    };

    try {
        const response = await fetch(`${API_BASE}/api/equipment/my-profile`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify(payload)
        });
        const data = await response.json();

        if (!response.ok) {
            message.textContent = data.error || "Failed to update profile.";
            message.className = "message error";
            return;
        }

        message.textContent = "Profile updated!";
        message.className = "message success";
        document.getElementById("farmerName").textContent = payload.name;

        await loadFarmerProfile();

        setTimeout(function() {
            document.getElementById("editProfileForm").classList.add("hidden");
            document.getElementById("profileDisplay").classList.remove("hidden");
            message.textContent = "";
        }, 1200);
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});

loadFarmerProfile();