/* =====================================================================
   ROUTE TO THE EQUIPMENT (used by the Home page and the My Requests page)
   Needs: farmer-common.js and mapbox-config.js loaded before this file.
   ===================================================================== */
/* =====================================================================
   FARMER'S LOCATION — IP ADDRESS ONLY (no GPS)
   Several free IP services are tried one after another; the first one
   that returns valid coordinates is used.
   ===================================================================== */
let farmerLat = null;
let farmerLng = null;
let farmerLocationLabel = "";
let ipLookupDone = false;

function fetchJSON(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(function() { controller.abort(); }, timeoutMs || 6000);
    return fetch(url, { signal: controller.signal })
        .then(function(res) { return res.json(); })
        .finally(function() { clearTimeout(timer); });
}

function makeLabel(city, region) {
    return [city, region].filter(Boolean).join(", ") || "your area";
}

const ipProviders = [
    // 1. ipwho.is
    async function() {
        const d = await fetchJSON("https://ipwho.is/");
        if (d && d.success && d.latitude && d.longitude) {
            return { lat: Number(d.latitude), lng: Number(d.longitude), label: makeLabel(d.city, d.region) };
        }
        return null;
    },
    // 2. geojs.io
    async function() {
        const d = await fetchJSON("https://get.geojs.io/v1/ip/geo.json");
        if (d && d.latitude && d.longitude) {
            return { lat: Number(d.latitude), lng: Number(d.longitude), label: makeLabel(d.city, d.region) };
        }
        return null;
    },
    // 3. ipapi.co
    async function() {
        const d = await fetchJSON("https://ipapi.co/json/");
        if (d && d.latitude && d.longitude) {
            return { lat: Number(d.latitude), lng: Number(d.longitude), label: makeLabel(d.city, d.region) };
        }
        return null;
    },
    // 4. ipinfo.io
    async function() {
        const d = await fetchJSON("https://ipinfo.io/json");
        if (d && d.loc) {
            const parts = d.loc.split(",");
            return { lat: Number(parts[0]), lng: Number(parts[1]), label: makeLabel(d.city, d.region) };
        }
        return null;
    }
];

async function getLocationByIP() {
    for (const provider of ipProviders) {
        try {
            const loc = await provider();
            if (loc && !isNaN(loc.lat) && !isNaN(loc.lng)) return loc;
        } catch (e) {
            // this service failed, try the next one
        }
    }
    return null;
}

let farmerLocationSource = "";

// Turns the farmer's saved profile address (village, taluk, district) into coordinates
async function getLocationFromProfile(nearLng, nearLat) {
    try {
        const p = (await getFarmerProfile()) || {};
        const attempts = [
            [p.village, p.taluk, p.district],
            [p.village, p.district],
            [p.taluk, p.district]
        ];
        for (const parts of attempts) {
            const text = parts.filter(Boolean).join(", ");
            if (!text) continue;
            const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(text)}.json` +
                        `?country=in&limit=1&access_token=${MAPBOX_TOKEN}` +
                        (nearLng && nearLat ? `&proximity=${nearLng},${nearLat}` : "");
            const data = await fetchJSON(url);
            if (data && data.features && data.features.length > 0) {
                const f = data.features[0];
                return { lat: f.center[1], lng: f.center[0], label: text };
            }
        }
    } catch (e) {}
    return null;
}

// Profile address first (more exact), IP address as backup
async function detectFarmerIPLocation(nearLng, nearLat) {
    farmerLat = null;
    farmerLng = null;

    let loc = await getLocationFromProfile(nearLng, nearLat);
    let source = "profile";

    if (!loc) {
        loc = await getLocationByIP();
        source = "ip";
    }

    ipLookupDone = true;
    if (loc) {
        farmerLat = loc.lat;
        farmerLng = loc.lng;
        farmerLocationLabel = loc.label;
        farmerLocationSource = source;
    }
}


/* =====================================================================
   ROUTE MODAL (Mapbox GL + Directions API)
   Route goes from the farmer's IP-based location to the equipment.
   ===================================================================== */
let routeMap = null;
let farmerMarker = null;
let equipMarker = null;

document.getElementById("closeRouteModal").addEventListener("click", function() {
    document.getElementById("routeModal").classList.add("hidden");
});

function buildStepText(step) {
    return step.maneuver.instruction || "Continue";
}

function formatStepDistance(meters) {
    if (meters >= 1000) return (meters / 1000).toFixed(1) + " km";
    return Math.round(meters) + " m";
}

async function openRouteModal(equipLat, equipLng, equipName) {
    document.getElementById("routeModalTitle").textContent = "Route to " + equipName;
    document.getElementById("routeModal").classList.remove("hidden");
    document.getElementById("routeInfo").textContent = "Loading route...";
    document.getElementById("routeDirections").innerHTML = "";

    // Find THIS farmer's start point (their saved address first, IP as backup)
    document.getElementById("routeInfo").textContent = "Finding your location...";
    await detectFarmerIPLocation(equipLng, equipLat);

    setTimeout(function() {
        if (!routeMap) {
            routeMap = new mapboxgl.Map({
                container: 'routeMap',
                style: 'mapbox://styles/mapbox/streets-v12',
                center: [equipLng, equipLat],
                zoom: 12
            });
            routeMap.addControl(new mapboxgl.NavigationControl());
        } else {
            routeMap.resize();
            if (routeMap.getLayer('route')) {
                routeMap.removeLayer('route');
                routeMap.removeSource('route');
            }
        }

        if (farmerMarker) { farmerMarker.remove(); farmerMarker = null; }
        if (equipMarker) { equipMarker.remove(); equipMarker = null; }

        equipMarker = new mapboxgl.Marker({ color: "#1e5f2e" })
            .setLngLat([equipLng, equipLat])
            .setPopup(new mapboxgl.Popup().setText(equipName))
            .addTo(routeMap);

        if (!farmerLat || !farmerLng) {
            routeMap.flyTo({ center: [equipLng, equipLat], zoom: 13 });
            document.getElementById("routeInfo").textContent =
                "Could not detect your location from your IP address (check your internet or turn off VPN/ad-blocker), so only the equipment location is shown.";
            return;
        }

        farmerMarker = new mapboxgl.Marker({ color: "#1a73e8" })
            .setLngLat([farmerLng, farmerLat])
            .setPopup(new mapboxgl.Popup().setText("Your location (" + farmerLocationLabel + ")"))
            .addTo(routeMap);

        const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${farmerLng},${farmerLat};${equipLng},${equipLat}?geometries=geojson&steps=true&overview=full&access_token=${MAPBOX_TOKEN}`;

        fetch(url)
            .then(res => res.json())
            .then(data => {
                if (!data.routes || data.routes.length === 0) {
                    throw new Error("No route found");
                }
                const route = data.routes[0];

                function addRouteLayer() {
                    routeMap.addSource('route', {
                        type: 'geojson',
                        data: { type: 'Feature', properties: {}, geometry: route.geometry }
                    });
                    routeMap.addLayer({
                        id: 'route',
                        type: 'line',
                        source: 'route',
                        layout: { 'line-join': 'round', 'line-cap': 'round' },
                        paint: { 'line-color': '#1e5f2e', 'line-width': 5 }
                    });
                }

                if (routeMap.isStyleLoaded()) {
                    addRouteLayer();
                } else {
                    routeMap.once('load', addRouteLayer);
                }

                const coords = route.geometry.coordinates;
                const bounds = coords.reduce(function(b, c) { return b.extend(c); }, new mapboxgl.LngLatBounds(coords[0], coords[0]));
                routeMap.fitBounds(bounds, { padding: 50 });

                const km = (route.distance / 1000).toFixed(1);
                const mins = Math.round(route.duration / 60);
                document.getElementById("routeInfo").textContent =
                    `From ${farmerLocationLabel} to ${equipName}. Distance: ${km} km. Estimated drive time: ${mins} min.` +
                    (farmerLocationSource === "profile"
                        ? " Start point taken from the address saved in your profile."
                        : " Start point is based on your IP address, which only shows your general area. Add your village and district in your Profile for a more exact distance.");

                const steps = route.legs[0].steps;
                let stepsHTML = "";
                steps.forEach(function(step, index) {
                    stepsHTML += `<div class="direction-step">
                        <span class="step-num">${index + 1}</span>
                        <span>${buildStepText(step)} <b>(${formatStepDistance(step.distance)})</b></span>
                    </div>`;
                });
                document.getElementById("routeDirections").innerHTML = stepsHTML;
            })
            .catch(() => {
                routeMap.flyTo({ center: [equipLng, equipLat], zoom: 12 });
                document.getElementById("routeInfo").textContent =
                    "Could not calculate a driving route right now. Markers shown instead.";
            });
    }, 100);
}