const express = require("express");
const { rateLimit } = require("express-rate-limit");
const logger = require("../utils/logger");
const mappls = require("../services/mappls-location.service");
const cache = require("../services/location-cache.service");
const normalizer = require("../services/location-normalizer.service");

const router = express.Router();
const MAX_QUERY_LENGTH = 45;

router.use(rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
        success: false,
        message: "Too many location requests. Try again shortly.",
        requestId: req.requestId
    })
}));

function badRequest(message) {
    return Object.assign(new Error(message), { status: 400 });
}

function requireText(value, field, maxLength) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
        throw badRequest(`${field} is required and must be at most ${maxLength} characters`);
    }
    return value.trim();
}

function coordinate(value, field, min, max) {
    if ((typeof value !== "string" && typeof value !== "number")
        || (typeof value === "string" && !/^-?(?:\d+\.?\d*|\.\d+)$/.test(value.trim()))) {
        throw badRequest(`${field} must be a valid number`);
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        throw badRequest(`${field} must be between ${min} and ${max}`);
    }
    return parsed;
}

function queryCoordinates(query) {
    if (query.lat === undefined && query.lng === undefined) return null;
    if (query.lat === undefined || query.lng === undefined) {
        throw badRequest("lat and lng must be provided together");
    }
    return {
        latitude: coordinate(query.lat, "lat", -90, 90),
        longitude: coordinate(query.lng, "lng", -180, 180)
    };
}

function bodyCoordinates(body, latitudeKey = "latitude", longitudeKey = "longitude") {
    return {
        latitude: coordinate(body?.[latitudeKey], latitudeKey, -90, 90),
        longitude: coordinate(body?.[longitudeKey], longitudeKey, -180, 180)
    };
}

function optionalText(query, key, maxLength = 100) {
    if (query[key] === undefined) return undefined;
    return requireText(query[key], key, maxLength);
}

function cacheKey(params) {
    return JSON.stringify(Object.fromEntries(Object.entries(params).sort(([a], [b]) => a.localeCompare(b))));
}

async function cached(namespace, params, ttlMs, loader) {
    return cache.withLocationCache(namespace, cacheKey(params), ttlMs, loader);
}

async function suggest(req) {
    const query = requireText(req.query.q ?? req.query.query, "q", MAX_QUERY_LENGTH);
    const coordinates = queryCoordinates(req.query);
    const limit = req.query.limit === undefined
        ? 5
        : coordinate(req.query.limit, "limit", 1, 20);
    if (!Number.isInteger(limit)) throw badRequest("limit must be a whole number from 1 to 20");

    const region = optionalText(req.query, "region", 8);
    const pod = optionalText(req.query, "pod", 12);
    const filter = optionalText(req.query, "filter", 200);
    const params = {
        query,
        ...(coordinates ? { location: `${coordinates.latitude},${coordinates.longitude}` } : {}),
        ...(region ? { region } : {}),
        ...(pod ? { pod } : {}),
        ...(filter ? { filter } : {})
    };
    const providerData = await cached("suggest", params, 30_000, () => mappls.autosuggest(params));
    const suggestions = normalizer.autosuggestItems(providerData)
        .map(normalizer.normalizePlace)
        .slice(0, limit);
    return { providerData, suggestions };
}

function normalizeGeocode(providerData) {
    return normalizer.geocodeItems(providerData).map(normalizer.normalizePlace);
}

async function reverseLookup(latitude, longitude) {
    const providerData = await mappls.reverseGeocode({ lat: String(latitude), lng: String(longitude) });
    return {
        providerData,
        location: normalizer.normalizeReverse(providerData, latitude, longitude)
    };
}

function asyncRoute(handler) {
    return (req, res) => Promise.resolve(handler(req, res)).catch(error => {
        logger.warn("Location request failed", {
            requestId: req.requestId,
            status: error.status || 500,
            upstreamStatus: error.upstreamStatus
        });
        res.status(error.status || 500).json({
            success: false,
            message: error.status === 400 || error.status === 501
                ? error.message
                : error.status === 500 && error.message === "Mappls API key is not configured"
                    ? error.message
                    : "Location service request failed",
            ...(error.upstreamStatus ? { upstreamStatus: error.upstreamStatus } : {}),
            ...(error.upstreamMessage ? { upstreamMessage: error.upstreamMessage } : {}),
            requestId: req.requestId
        });
    });
}

// New normalized type-ahead endpoint. Mappls may not include coordinates for
// every autosuggest result; absent fields remain null until a place is resolved.
router.get("/suggest", asyncRoute(async (req, res) => {
    const result = await suggest(req);
    res.json({ success: true, data: { suggestions: result.suggestions }, requestId: req.requestId });
}));

// Backwards-compatible alias: retain the raw Mappls response under data.
router.get("/autocomplete", asyncRoute(async (req, res) => {
    const result = await suggest(req);
    res.json({
        success: true,
        data: result.providerData,
        normalized: { suggestions: result.suggestions },
        requestId: req.requestId
    });
}));

router.get("/geocode", asyncRoute(async (req, res) => {
    const address = requireText(req.query.address, "address", 500);
    const itemCount = req.query.itemCount === undefined
        ? undefined
        : coordinate(req.query.itemCount, "itemCount", 1, 10);
    if (itemCount !== undefined && !Number.isInteger(itemCount)) {
        throw badRequest("itemCount must be a whole number from 1 to 10");
    }
    const podFilter = optionalText(req.query, "podFilter", 20);
    const bound = optionalText(req.query, "bound", 20);
    if (podFilter && bound) throw badRequest("podFilter and bound cannot be used together");
    const region = optionalText(req.query, "region", 8);
    const params = {
        address,
        ...(itemCount ? { itemCount: String(itemCount) } : {}),
        ...(req.query.bias !== undefined ? { bias: String(coordinate(req.query.bias, "bias", -1, 1)) } : {}),
        ...(podFilter ? { podFilter } : {}),
        ...(bound ? { bound } : {}),
        ...(region ? { region } : {})
    };
    if (params.bias !== undefined && !["-1", "0", "1"].includes(params.bias)) {
        throw badRequest("bias must be -1, 0, or 1");
    }
    const providerData = await cached("geocode", params, 5 * 60_000, () => mappls.geocode(params));
    res.json({ success: true, data: providerData, normalized: { locations: normalizeGeocode(providerData) }, requestId: req.requestId });
}));

async function handleReverse(req, res, normalizedOnly) {
    const coordinates = queryCoordinates(req.query);
    if (!coordinates) throw badRequest("lat and lng are required");
    const result = await reverseLookup(coordinates.latitude, coordinates.longitude);
    if (normalizedOnly) {
        return res.json({ success: true, data: result.location, requestId: req.requestId });
    }
    return res.json({ success: true, data: result.providerData, normalized: result.location, requestId: req.requestId });
}

router.get("/reverse", asyncRoute((req, res) => handleReverse(req, res, true)));
router.get("/reverse-geocode", asyncRoute((req, res) => handleReverse(req, res, false)));

router.post("/current", asyncRoute(async (req, res) => {
    const coordinates = bodyCoordinates(req.body);
    const result = await reverseLookup(coordinates.latitude, coordinates.longitude);
    res.json({ success: true, data: result.location, requestId: req.requestId });
}));

router.get("/nearby", asyncRoute(async (req, res) => {
    const coordinates = queryCoordinates(req.query);
    if (!coordinates) throw badRequest("lat and lng are required");
    const category = requireText(req.query.category, "category", 80);
    const radius = req.query.radius === undefined ? 1000 : coordinate(req.query.radius, "radius", 500, 10000);
    if (!Number.isInteger(radius)) throw badRequest("radius must be a whole number from 500 to 10000 metres");
    const categoryCode = optionalText(req.query, "categoryCode", 32);
    const page = req.query.page === undefined ? undefined : coordinate(req.query.page, "page", 1, 1000);
    if (page !== undefined && !Number.isInteger(page)) throw badRequest("page must be a positive whole number");

    const params = {
        keywords: category,
        refLocation: `${coordinates.latitude},${coordinates.longitude}`,
        radius: String(radius),
        ...(categoryCode ? { filter: `categoryCode:${categoryCode}` } : {}),
        ...(page ? { page: String(page) } : {}),
        sortBy: "dist:asc"
    };
    const providerData = await cached("nearby", params, 2 * 60_000, () => mappls.nearby(params));
    const places = normalizer.nearbyItems(providerData)
        .map(normalizer.normalizePlace)
        .sort((a, b) => {
            if (a.distanceMeters === null && b.distanceMeters === null) return 0;
            if (a.distanceMeters === null) return 1;
            if (b.distanceMeters === null) return -1;
            return a.distanceMeters - b.distanceMeters;
    });
    res.json({ success: true, data: { places, radiusMeters: radius, distanceType: "provider" }, requestId: req.requestId });
}));

router.get("/details/:eloc", asyncRoute(async (req, res) => {
    const eloc = requireText(req.params.eloc, "eLoc", 6).toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(eloc)) throw badRequest("eLoc must be a six-character alphanumeric Mappls identifier");
    const providerData = await cached("details", { eloc }, 5 * 60_000, () => mappls.placeDetails(eloc));
    res.json({ success: true, data: normalizer.normalizePlace(providerData), requestId: req.requestId });
}));

router.post("/distance", asyncRoute(async (req, res) => {
    const origin = bodyCoordinates(req.body?.origin);
    const destination = bodyCoordinates(req.body?.destination);
    const mode = req.body?.mode ?? "road";
    if (mode !== "road") throw badRequest("Only road distance is supported");

    const routeData = await mappls.route(origin, destination);
    const route = Array.isArray(routeData?.routes) ? routeData.routes[0] : null;
    return res.json({
        success: true,
        data: {
            mode,
            roadDistanceMeters: normalizer.numberOrNull(route?.distance),
            estimatedDurationSeconds: normalizer.numberOrNull(route?.duration),
            routeProfile: "driving",
            trafficAware: false
        },
        requestId: req.requestId
    });
}));

module.exports = router;
