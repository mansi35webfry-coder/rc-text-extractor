function first(...values) {
    return values.find(value => value !== undefined && value !== null && value !== "") ?? null;
}

function numberOrNull(value) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value !== "string" || !value.trim()) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function getCoordinates(item) {
    const latitude = numberOrNull(first(item?.latitude, item?.lat, item?.location?.latitude, item?.location?.lat));
    const longitude = numberOrNull(first(item?.longitude, item?.lng, item?.lon, item?.location?.longitude, item?.location?.lng, item?.location?.lon));
    return { latitude, longitude };
}

function normalizePlace(item = {}) {
    const coordinates = getCoordinates(item);
    return {
        placeName: first(item.placeName, item.name, item.poi, item.houseName),
        fullAddress: first(item.placeAddress, item.formattedAddress, item.formatted_address, item.address),
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        eLoc: first(item.eLoc, item.eloc, item.place_id, item.placeId),
        placeType: first(item.type, item.placeType, item.geocodeLevel),
        locality: first(item.locality),
        subLocality: first(item.subLocality, item.sublocality),
        subDistrict: first(item.subDistrict, item.subdistrict),
        district: first(item.district),
        city: first(item.city),
        state: first(item.state),
        pincode: first(item.pincode, item.pinCode),
        category: first(item.category, item.categoryName, item.keywords?.categoryName),
        distanceMeters: numberOrNull(first(item.distance, item.distanceMeters, item.distance_meters))
    };
}

function asArray(value) {
    if (Array.isArray(value)) return value;
    return value && typeof value === "object" ? [value] : [];
}

function autosuggestItems(response) {
    if (Array.isArray(response)) return response;
    return [
        ...asArray(response?.suggestedLocations),
        ...asArray(response?.userAddedLocations)
    ];
}

function geocodeItems(response) {
    return asArray(response?.copResults ?? response?.results ?? response);
}

function reverseResult(response) {
    const candidate = response?.results ?? response?.copResults ?? response;
    return Array.isArray(candidate) ? candidate[0] ?? null : candidate;
}

function nearbyItems(response) {
    return asArray(response?.suggestedLocations ?? response?.results ?? response?.nearbyLocations);
}

function normalizeReverse(response, latitude, longitude) {
    const result = reverseResult(response);
    if (!result || typeof result !== "object") {
        return {
            ...normalizePlace(),
            latitude: numberOrNull(latitude),
            longitude: numberOrNull(longitude),
            formattedAddress: null
        };
    }
    const place = normalizePlace(result);
    return {
        ...place,
        latitude: numberOrNull(first(place.latitude, latitude)),
        longitude: numberOrNull(first(place.longitude, longitude)),
        formattedAddress: place.fullAddress
    };
}

module.exports = {
    normalizePlace,
    autosuggestItems,
    geocodeItems,
    nearbyItems,
    normalizeReverse,
    numberOrNull
};
