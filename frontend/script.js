function selectUserType(type) {
    document.getElementById("userSelection").classList.add("hidden");
    if (type === "farmer") {
        document.getElementById("farmerAuth").classList.remove("hidden");
        generateCaptcha("farmerCaptchaCanvas");
    }
    if (type === "owner") {
        document.getElementById("ownerAuth").classList.remove("hidden");
        generateCaptcha("ownerCaptchaCanvas");
    }
}

function goBack() {
    document.getElementById("farmerAuth").classList.add("hidden");
    document.getElementById("ownerAuth").classList.add("hidden");
    document.getElementById("userSelection").classList.remove("hidden");
}

function showFarmerRegister() {
    document.getElementById("farmerLogin").classList.add("hidden");
    document.getElementById("farmerRegister").classList.remove("hidden");
}
function showFarmerLogin() {
    document.getElementById("farmerRegister").classList.add("hidden");
    document.getElementById("farmerLogin").classList.remove("hidden");
    generateCaptcha("farmerCaptchaCanvas");
}
function showOwnerRegister() {
    document.getElementById("ownerLogin").classList.add("hidden");
    document.getElementById("ownerRegister").classList.remove("hidden");
}
function showOwnerLogin() {
    document.getElementById("ownerRegister").classList.add("hidden");
    document.getElementById("ownerLogin").classList.remove("hidden");
    generateCaptcha("ownerCaptchaCanvas");
}

function togglePassword(inputId, button) {
    const input = document.getElementById(inputId);
    if (input.type === "password") {
        input.type = "text";
        button.textContent = "Hide";
    } else {
        input.type = "password";
        button.textContent = "Show";
    }
}

/* ---------------- CAPTCHA ---------------- */
const captchaValues = {};

function generateCaptcha(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';
    let text = '';
    for (let i = 0; i < 6; i++) {
        text += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    captchaValues[canvasId] = text;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#f3f8f4';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < 6; i++) {
        ctx.strokeStyle = 'rgba(45,122,62,' + (0.15 + Math.random() * 0.2) + ')';
        ctx.beginPath();
        ctx.moveTo(Math.random() * canvas.width, Math.random() * canvas.height);
        ctx.lineTo(Math.random() * canvas.width, Math.random() * canvas.height);
        ctx.stroke();
    }

    for (let i = 0; i < text.length; i++) {
        ctx.save();
        const x = 14 + i * 22;
        const y = 30 + (Math.random() * 8 - 4);
        const angle = (Math.random() * 30 - 15) * Math.PI / 180;
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.font = 'bold 22px Arial';
        ctx.fillStyle = '#1e5f2e';
        ctx.fillText(text[i], 0, 0);
        ctx.restore();
    }

    for (let i = 0; i < 25; i++) {
        ctx.fillStyle = 'rgba(45,122,62,0.35)';
        ctx.beginPath();
        ctx.arc(Math.random() * canvas.width, Math.random() * canvas.height, 1.1, 0, Math.PI * 2);
        ctx.fill();
    }
}

function isCaptchaValid(canvasId, inputId) {
    const entered = document.getElementById(inputId).value;
    return entered === captchaValues[canvasId];
}

/* ---------------- DISTRICT / TALUK ---------------- */
const locationData = {
    "Bengaluru Urban": ["Bengaluru North", "Bengaluru South", "Bengaluru East", "Anekal"],
    "Bengaluru Rural": ["Devanahalli", "Doddaballapura", "Hoskote", "Nelamangala"]
};

function populateDistricts(selectId) {
    const select = document.getElementById(selectId);
    select.innerHTML = '<option value="">Select district</option>';
    Object.keys(locationData).forEach(function(district) {
        const option = document.createElement("option");
        option.value = district;
        option.textContent = district;
        select.appendChild(option);
    });
}

function setupDistrictTalukLink(districtId, talukId) {
    const districtSelect = document.getElementById(districtId);
    const talukSelect = document.getElementById(talukId);

    populateDistricts(districtId);

    districtSelect.addEventListener("change", function() {
        const selectedDistrict = districtSelect.value;
        talukSelect.innerHTML = "";
        if (!selectedDistrict) {
            talukSelect.innerHTML = '<option value="">Select district first</option>';
            return;
        }
        const defaultOption = document.createElement("option");
        defaultOption.value = "";
        defaultOption.textContent = "Select taluk";
        talukSelect.appendChild(defaultOption);
        locationData[selectedDistrict].forEach(function(taluk) {
            const option = document.createElement("option");
            option.value = taluk;
            option.textContent = taluk;
            talukSelect.appendChild(option);
        });
    });
}

setupDistrictTalukLink("farmerDistrict", "farmerTaluk");
setupDistrictTalukLink("ownerDistrict", "ownerTaluk");

/* ---------------- PASSWORD VALIDATION ---------------- */
function isValidPassword(password) {
    return (
        password.length >= 8 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[!@#$%^&*(),.?":{}|<>_\-+=]/.test(password)
    );
}

/* ---------------- FARMER REGISTER ---------------- */
document.getElementById("farmerRegister").addEventListener("submit", async function(event) {
    event.preventDefault();

    const name = document.getElementById("farmerName").value.trim();
    const phone = document.getElementById("farmerPhone").value.trim();
    const email = document.getElementById("farmerRegisterEmail").value.trim();
    const district = document.getElementById("farmerDistrict").value;
    const taluk = document.getElementById("farmerTaluk").value;
    const village = document.getElementById("farmerVillage").value.trim();
    const password = document.getElementById("farmerRegisterPassword").value;
    const confirmPassword = document.getElementById("farmerConfirmPassword").value;
    const message = document.getElementById("farmerRegisterMessage");

    if (!isValidPassword(password)) {
        message.textContent = "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.";
        message.className = "message error";
        return;
    }
    if (password !== confirmPassword) {
        message.textContent = "Passwords do not match.";
        message.className = "message error";
        return;
    }

    try {
        const response = await fetch("/api/auth/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, phone, email, password, district, taluk, village, user_type: "farmer" })
        });
        const data = await response.json();
        if (!response.ok) {
            message.textContent = data.error || "Registration failed.";
            message.className = "message error";
            return;
        }
        message.textContent = "Farmer account created successfully! You can now log in.";
        message.className = "message success";
        document.getElementById("farmerRegister").reset();
        setTimeout(function() {
            showFarmerLogin();
            document.getElementById("farmerLoginEmail").value = email;
        }, 1200);
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});

/* ---------------- FARMER LOGIN ---------------- */
document.getElementById("farmerLogin").addEventListener("submit", async function(event) {
    event.preventDefault();
    const email = document.getElementById("farmerLoginEmail").value.trim();
    const password = document.getElementById("farmerLoginPassword").value;
    const message = document.getElementById("farmerLoginMessage");

    if (!isCaptchaValid("farmerCaptchaCanvas", "farmerCaptchaInput")) {
        message.textContent = "Captcha does not match. Please try again.";
        message.className = "message error";
        generateCaptcha("farmerCaptchaCanvas");
        document.getElementById("farmerCaptchaInput").value = "";
        return;
    }

    try {
        const response = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password, user_type: "farmer" })
        });
        const data = await response.json();
        if (!response.ok) {
            message.textContent = data.error || "Login failed.";
            message.className = "message error";
            generateCaptcha("farmerCaptchaCanvas");
            return;
        }
        message.textContent = "Farmer login successful!";
        message.className = "message success";
        localStorage.setItem("token", data.token);
        localStorage.setItem("loggedInUser", JSON.stringify(data.user));
        setTimeout(function() {
            window.location.href = "farmer-pages/farmer-home.html";
        }, 500);
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});

/* ---------------- OWNER REGISTER ---------------- */
document.getElementById("ownerRegister").addEventListener("submit", async function(event) {
    event.preventDefault();

    const name = document.getElementById("ownerName").value.trim();
    const phone = document.getElementById("ownerPhone").value.trim();
    const email = document.getElementById("ownerRegisterEmail").value.trim();
    const district = document.getElementById("ownerDistrict").value;
    const taluk = document.getElementById("ownerTaluk").value;
    const village = document.getElementById("ownerVillage").value.trim();
    const password = document.getElementById("ownerRegisterPassword").value;
    const confirmPassword = document.getElementById("ownerConfirmPassword").value;
    const message = document.getElementById("ownerRegisterMessage");

    if (!isValidPassword(password)) {
        message.textContent = "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.";
        message.className = "message error";
        return;
    }
    if (password !== confirmPassword) {
        message.textContent = "Passwords do not match.";
        message.className = "message error";
        return;
    }

    try {
        const response = await fetch("/api/auth/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, phone, email, password, district, taluk, village, user_type: "owner" })
        });
        const data = await response.json();
        if (!response.ok) {
            message.textContent = data.error || "Registration failed.";
            message.className = "message error";
            return;
        }
        message.textContent = "Equipment owner account created successfully! You can now log in.";
        message.className = "message success";
        document.getElementById("ownerRegister").reset();
        setTimeout(function() {
            showOwnerLogin();
            document.getElementById("ownerLoginEmail").value = email;
        }, 1200);
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});

/* ---------------- OWNER LOGIN ---------------- */
document.getElementById("ownerLogin").addEventListener("submit", async function(event) {
    event.preventDefault();
    const email = document.getElementById("ownerLoginEmail").value.trim();
    const password = document.getElementById("ownerLoginPassword").value;
    const message = document.getElementById("ownerLoginMessage");

    if (!isCaptchaValid("ownerCaptchaCanvas", "ownerCaptchaInput")) {
        message.textContent = "Captcha does not match. Please try again.";
        message.className = "message error";
        generateCaptcha("ownerCaptchaCanvas");
        document.getElementById("ownerCaptchaInput").value = "";
        return;
    }

    try {
        const response = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password, user_type: "owner" })
        });
        const data = await response.json();
        if (!response.ok) {
            message.textContent = data.error || "Login failed.";
            message.className = "message error";
            generateCaptcha("ownerCaptchaCanvas");
            return;
        }
        message.textContent = "Owner login successful!";
        message.className = "message success";
        localStorage.setItem("token", data.token);
        localStorage.setItem("loggedInUser", JSON.stringify(data.user));
        setTimeout(function() {
            window.location.href = "owner-pages/owner-home.html";
        }, 500);
    } catch (err) {
        message.textContent = "Server error. Please try again.";
        message.className = "message error";
    }
});