const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const locationRoutes = require("../src/routes/location.routes");
const requestIdMiddleware = require("../src/middleware/request-id.middleware");
const cache = require("../src/services/location-cache.service");
const logger = require("../src/utils/logger");

const originalFetch = global.fetch;
const previousEnv = {
    MAPPLS_API_KEY: process.env.MAPPLS_API_KEY
};
const providerCalls = [];
let providerFetch;
let server;
let baseUrl;

function providerResponse(body, status = 200, headers = {}) {
    return new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", ...headers }
    });
}

function setProviderFetch(implementation) {
    providerFetch = implementation;
    global.fetch = async (url, options) => {
        providerCalls.push({ url: String(url), options });
        return providerFetch(url, options);
    };
}

async function request(method, path, body) {
    const url = new URL(path, baseUrl);
    return new Promise((resolve, reject) => {
        const req = http.request(url, {
            method,
            headers: body === undefined ? {} : { "content-type": "application/json" }
        }, res => {
            let responseBody = "";
            res.setEncoding("utf8");
            res.on("data", chunk => { responseBody += chunk; });
            res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(responseBody) }));
        });
        req.on("error", reject);
        if (body !== undefined) req.write(JSON.stringify(body));
        req.end();
    });
}

test.before(async () => {
    const app = express();
    app.use(express.json());
    app.use(requestIdMiddleware);
    app.use("/api/location", locationRoutes);
    server = app.listen(0);
    await new Promise(resolve => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

const originalWarn = logger.warn;
test.before(() => { logger.warn = () => {}; });

test.after(async () => {
    await new Promise(resolve => server.close(resolve));
    global.fetch = originalFetch;
    logger.warn = originalWarn;
    for (const [name, value] of Object.entries(previousEnv)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    }
});

test.beforeEach(() => {
    providerCalls.length = 0;
    cache.clearLocationCache();
    process.env.MAPPLS_API_KEY = "test-static-key";
    setProviderFetch(async () => providerResponse({}));
});

test("suggest supports query bias, normalizes Mappls fields, and caps results", async () => {
    setProviderFetch(async () => providerResponse({ suggestedLocations: [
        { placeName: "Hazratganj", placeAddress: "Lucknow, Uttar Pradesh", eLoc: "ABC123", type: "POI" },
        { placeName: "Hazratganj Market", placeAddress: "Lucknow", eLoc: "DEF456", type: "POI" }
    ] }));
    const result = await request("GET", "/api/location/suggest?q=Hazratganj&lat=26.85&lng=80.94&limit=1");
    assert.equal(result.status, 200);
    assert.equal(result.body.data.suggestions.length, 1);
    assert.deepEqual(result.body.data.suggestions[0], {
        placeName: "Hazratganj",
        fullAddress: "Lucknow, Uttar Pradesh",
        latitude: null,
        longitude: null,
        eLoc: "ABC123",
        placeType: "POI",
        locality: null,
        subLocality: null,
        subDistrict: null,
        district: null,
        city: null,
        state: null,
        pincode: null,
        category: null,
        distanceMeters: null
    });
    const url = new URL(providerCalls[0].url);
    assert.equal(url.searchParams.get("location"), "26.85,80.94");
    assert.equal(url.searchParams.get("access_token"), "test-static-key");
});

test("legacy autocomplete keeps provider data while adding normalized results", async () => {
    const providerData = { suggestedLocations: [{ placeName: "Cafe", eLoc: "ABC123" }] };
    setProviderFetch(async () => providerResponse(providerData));
    const result = await request("GET", "/api/location/autocomplete?query=cafe");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data, providerData);
    assert.equal(result.body.normalized.suggestions[0].placeName, "Cafe");
});

test("geocode normalizes one or many results and caches stable searches", async () => {
    setProviderFetch(async () => providerResponse({ copResults: [
        { formattedAddress: "Connaught Place, New Delhi", latitude: "28.63", longitude: "77.21", eLoc: "ABC123", city: "New Delhi" },
        { formattedAddress: "Another result", eLoc: "DEF456" }
    ] }));
    const first = await request("GET", "/api/location/geocode?address=Connaught%20Place&itemCount=2");
    const second = await request("GET", "/api/location/geocode?address=Connaught%20Place&itemCount=2");
    assert.equal(first.status, 200);
    assert.equal(first.body.normalized.locations.length, 2);
    assert.equal(first.body.normalized.locations[0].latitude, 28.63);
    assert.equal(first.body.normalized.locations[0].longitude, 77.21);
    assert.deepEqual(second.body.data, first.body.data);
    assert.equal(providerCalls.length, 1);
});

test("reverse and current endpoints normalize address tokens without caching GPS lookups", async () => {
    setProviderFetch(async () => providerResponse({ results: [{
        formatted_address: "Hazratganj, Lucknow, Uttar Pradesh",
        locality: "Hazratganj",
        city: "Lucknow",
        state: "Uttar Pradesh",
        pincode: "226001"
    }] }));
    const reverse = await request("GET", "/api/location/reverse?lat=26.8467&lng=80.9462");
    const current = await request("POST", "/api/location/current", { latitude: 26.8467, longitude: 80.9462 });
    assert.equal(reverse.body.data.formattedAddress, "Hazratganj, Lucknow, Uttar Pradesh");
    assert.equal(current.body.data.city, "Lucknow");
    assert.equal(current.body.data.latitude, 26.8467);
    assert.equal(providerCalls.length, 2);
});

test("nearby search forwards category and radius and returns Mappls distances", async () => {
    setProviderFetch(async () => providerResponse({ suggestedLocations: [
        { placeName: "Far Hospital", latitude: 26.86, longitude: 80.96, eLoc: "FAR123", distance: 1800 },
        { placeName: "Near Hospital", latitude: 26.847, longitude: 80.947, eLoc: "NEA123", distance: 150 }
    ] }));
    const result = await request("GET", "/api/location/nearby?lat=26.8467&lng=80.9462&category=hospital&radius=3000");
    assert.equal(result.status, 200);
    assert.equal(result.body.data.places[0].placeName, "Near Hospital");
    assert.equal(result.body.data.places[0].distanceMeters, 150);
    assert.equal(result.body.data.distanceType, "provider");
    const url = new URL(providerCalls[0].url);
    assert.equal(url.pathname, "/search/places/nearby/json");
    assert.equal(url.searchParams.get("keywords"), "hospital");
    assert.equal(url.searchParams.get("radius"), "3000");
});

test("Place Details uses the Static Key and normalizes provider data", async () => {
    setProviderFetch(async url => {
        const parsed = new URL(String(url));
        assert.equal(parsed.origin, "https://place.mappls.com");
        assert.equal(parsed.pathname, "/O2O/entity/place-details/ABC123");
        assert.equal(parsed.searchParams.get("access_token"), "test-static-key");
        return providerResponse({ name: "The Lalit", address: "New Delhi", eloc: "ABC123", latitude: 28.6, longitude: 77.2 });
    });
    const result = await request("GET", "/api/location/details/ABC123");
    assert.equal(result.status, 200);
    assert.equal(result.body.data.placeName, "The Lalit");
    assert.equal(result.body.data.latitude, 28.6);
    assert.equal(providerCalls.length, 1);
});

test("Place Details reports an upstream authorization failure without exposing the key", async () => {
    setProviderFetch(async () => providerResponse({ message: "Access Denied: test-static-key" }, 401));
    const result = await request("GET", "/api/location/details/ABC123");
    assert.equal(result.status, 401);
    assert.equal(result.body.upstreamMessage, "Access Denied: [redacted]");
    assert.equal(providerCalls.length, 1);
});

test("distance returns Mappls road distance and estimated duration", async () => {
    const body = {
        origin: { latitude: 26.8467, longitude: 80.9462 },
        destination: { latitude: 26.85, longitude: 80.949 },
        mode: "road"
    };
    setProviderFetch(async () => providerResponse({ routes: [{ distance: 650, duration: 120 }] }));
    const result = await request("POST", "/api/location/distance", body);
    assert.equal(result.status, 200);
    assert.equal(result.body.data.roadDistanceMeters, 650);
    assert.equal(result.body.data.estimatedDurationSeconds, 120);
    assert.equal(result.body.data.trafficAware, false);
    assert.match(providerCalls[0].url, /80\.9462,26\.8467;80\.949,26\.85/);
});

test("invalid coordinates and missing inputs fail before calling Mappls", async () => {
    const badCoordinate = await request("GET", "/api/location/reverse?lat=91&lng=0");
    const missingAddress = await request("GET", "/api/location/geocode");
    const partialBias = await request("GET", "/api/location/suggest?q=abc&lat=1");
    assert.equal(badCoordinate.status, 400);
    assert.equal(missingAddress.status, 400);
    assert.equal(partialBias.status, 400);
    assert.equal(providerCalls.length, 0);
});

test("Mappls errors are surfaced without exposing credentials", async () => {
    setProviderFetch(async () => providerResponse({ error_description: "Token was not recognised: test-static-key" }, 400));
    const result = await request("GET", "/api/location/geocode?address=Lucknow");
    assert.equal(result.status, 400);
    assert.equal(result.body.upstreamMessage, "Token was not recognised: [redacted]");
    assert.ok(!JSON.stringify(result.body).includes("test-static-key"));
});

test("transient Mappls 5xx errors are retried", async () => {
    let attempts = 0;
    setProviderFetch(async () => {
        attempts += 1;
        return attempts === 1 ? providerResponse({ message: "try again" }, 503) : providerResponse({ copResults: [] });
    });
    const result = await request("GET", "/api/location/geocode?address=retry-test");
    assert.equal(result.status, 200);
    assert.equal(attempts, 2);
});

test("transport failures retry and then return a gateway error", async () => {
    let attempts = 0;
    setProviderFetch(async () => {
        attempts += 1;
        throw new TypeError("network unavailable");
    });
    const result = await request("GET", "/api/location/geocode?address=network-test");
    assert.equal(result.status, 502);
    assert.equal(attempts, 3);
});

test("location cache expires entries by TTL", async () => {
    let calls = 0;
    const load = async () => ++calls;
    assert.equal(await cache.withLocationCache("ttl-test", "same", 15, load), 1);
    assert.equal(await cache.withLocationCache("ttl-test", "same", 15, load), 1);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(await cache.withLocationCache("ttl-test", "same", 15, load), 2);
});

test("location rate limit returns a bounded 429 response", async () => {
    let last;
    for (let index = 0; index < 61; index += 1) {
        last = await request("GET", "/api/location/reverse?lat=91&lng=0");
    }
    assert.equal(last.status, 429);
    assert.match(last.body.message, /Too many location requests/);
});
