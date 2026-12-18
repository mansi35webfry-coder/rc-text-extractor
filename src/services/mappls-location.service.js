const SEARCH_BASE_URL = "https://search.mappls.com/search";
const ROUTE_BASE_URL = "https://route.mappls.com/route/direction";
const DETAILS_BASE_URL = "https://place.mappls.com/O2O/entity/place-details";
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RETRIES = 2;

function redactSecrets(value) {
    let text = String(value ?? "");
    for (const secret of [process.env.MAPPLS_API_KEY]) {
        if (secret) text = text.replaceAll(secret, "[redacted]");
    }
    return text;
}

function serviceError(message, status, extra = {}) {
    return Object.assign(new Error(message), { status, ...extra });
}

function retryDelay(attempt, response) {
    const retryAfter = Number(response?.headers?.get("retry-after"));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
        return Math.min(retryAfter * 1000, 2000);
    }
    return Math.min(200 * (2 ** attempt), 1000);
}

async function fetchWithRetry(url, options = {}, retries = MAX_RETRIES) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
        let response;
        try {
            response = await fetch(url, {
                ...options,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            });
        } catch (error) {
            lastError = error;
            if (attempt === retries) break;
            await new Promise(resolve => setTimeout(resolve, retryDelay(attempt)));
            continue;
        }

        if (response.status < 500 || attempt === retries) return response;
        await response.body?.cancel().catch(() => {});
        await new Promise(resolve => setTimeout(resolve, retryDelay(attempt, response)));
    }
    throw serviceError("Could not connect to Mappls", 502, { cause: lastError });
}

async function readResponse(response, apiKey) {
    if (response.status === 204) return null;
    const responseText = await response.text();
    let body = null;
    try {
        body = responseText ? JSON.parse(responseText) : null;
    } catch {
        body = null;
    }

    if (!response.ok) {
        const detail = body
            ? (body.error_description || body.message || body.error || body.responseMessage || JSON.stringify(body))
            : responseText;
        throw serviceError("Mappls location request failed", response.status >= 500 ? 502 : response.status, {
            upstreamStatus: response.status,
            upstreamMessage: redactSecrets(String(detail).slice(0, 1000).replaceAll(apiKey || "\u0000", "[redacted]"))
        });
    }
    return body ?? responseText;
}

function authorizedSearchUrl(path, params) {
    const apiKey = process.env.MAPPLS_API_KEY;
    if (!apiKey) throw serviceError("Mappls API key is not configured", 500);
    const url = new URL(`${SEARCH_BASE_URL}/${path}`);
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    url.searchParams.set("access_token", apiKey);
    return { url, apiKey };
}

async function requestSearch(path, params) {
    const { url, apiKey } = authorizedSearchUrl(path, params);
    const response = await fetchWithRetry(url);
    return readResponse(response, apiKey);
}

function autosuggest(params) {
    return requestSearch("places/autosuggest/json", params);
}

function geocode(params) {
    return requestSearch("address/geocode", params);
}

function reverseGeocode(params) {
    return requestSearch("address/rev-geocode", params);
}

function nearby(params) {
    return requestSearch("places/nearby/json", params);
}

async function placeDetails(eloc) {
    const apiKey = process.env.MAPPLS_API_KEY;
    if (!apiKey) throw serviceError("Mappls API key is not configured", 500);
    const url = new URL(`${DETAILS_BASE_URL}/${encodeURIComponent(eloc)}`);
    url.searchParams.set("access_token", apiKey);
    const response = await fetchWithRetry(url);
    return readResponse(response, apiKey);
}

async function route(origin, destination) {
    const apiKey = process.env.MAPPLS_API_KEY;
    if (!apiKey) throw serviceError("Mappls API key is not configured", 500);
    // Mappls route coordinates are longitude,latitude (unlike the public API input).
    const coordinates = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
    const url = new URL(`${ROUTE_BASE_URL}/route_adv/driving/${coordinates}`);
    url.searchParams.set("access_token", apiKey);
    const response = await fetchWithRetry(url);
    return readResponse(response, apiKey);
}

module.exports = {
    autosuggest,
    geocode,
    reverseGeocode,
    nearby,
    placeDetails,
    route
};
