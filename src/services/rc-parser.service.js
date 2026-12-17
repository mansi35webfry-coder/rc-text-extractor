
function extractField(text, pattern) {
    const match = text.match(pattern);
    return match ? match[1].trim() : null;
}

function cleanValue(value) {
    if (!value) return null;

    return value
        .replace(/\s+/g, " ")
        .replace(/^[©|+]+\s*/, "")
        .replace(/\s*[—-]\s*lh$/i, "")
        .replace(/\s*\[m0\].*$/i, "")
        .replace(/\s+en\s+or\s+1$/i, "")
        .trim();
}

function parseRC(text) {

    const normalizedText = text
        .replace(/\r/g, "")
        .replace(/[ \t]+/g, " ");

    return {

        // Registration Number
        registrationNumber: extractField(
            normalizedText,
            /Registration\s*No\s*[:.+\-]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{1,3}\s*\d{1,4})/i
        ),

        // Owner Name
        ownerName: cleanValue(extractField(
            normalizedText,
            /Owner\s*Name\s*[:\-]?\s*(.*?)(?=\s+s?on\/wife\/daughter|\n|$)/i
        )),

        // Vehicle Class
        vehicleClass: cleanValue(extractField(
            normalizedText,
            /Class\s*of\s*Vehicle\s*[:\-]?\s*(.*?)(?=\s+Link\s+Vehicle|\n|$)/i
        )),

        // Fuel Type
        fuelType: extractField(
            normalizedText,
            /\bFuel\s*[:\-]?\s*([A-Z]+)/i
        ),

        // Maker Name
        maker: (
    cleanValue(extractField(
        normalizedText,
        /Maker'?s?\s*Name\s*[:\-]?\s*([^\n]+)/i
    )) || ""
).replace(/\s+\d+\s*=\s*$/, "") || null,

        // Model
        model: extractField(
            normalizedText,
            /\bModel\s*[:\-]?\s*([^\n]+)/i
        ),

        // Registration Date
     registrationDate: extractField(
    normalizedText,
    /(?:Registration|agistration)\s*Date\s*[:.+\-]?\s*(\d{1,2}[-\/][A-Z]{3}[-\/]\d{4})/i
),

        // Chassis Number
        chassisNumber: extractField(
            normalizedText,
            /(?:Chassis|hassis)\s*No\.?\s*[:\-]?\s*([A-Z0-9]+)/i
        ),

        // Engine Number
        engineNumber: extractField(
            normalizedText,
            /Engine\s*No\.?\s*[:\-]?\s*([A-Z0-9]+)/i
        )
    };
}

module.exports = parseRC;
