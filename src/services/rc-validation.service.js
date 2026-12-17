
function validateRC(rcData, extractedText) {

    // Normalize text for checking
    const text = extractedText.toLowerCase();

    // 1. Check RC-related keywords
    const hasRCKeywords =
        /certificate of registration|registration no|registration date/i.test(text);

    if (!hasRCKeywords) {
        return {
            valid: false,
            message: "Uploaded document is not a valid RC."
        };
    }

    // 2. Validate registration number format
    const registrationPattern = /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4}$/;

    if (
        !rcData.registrationNumber ||
        !registrationPattern.test(
            rcData.registrationNumber.replace(/\s/g, "").toUpperCase()
        )
    ) {
        return {
            valid: false,
            message: "Invalid or missing vehicle registration number."
        };
    }

    // 3. Check essential RC fields
    const requiredFields = [
        "ownerName",
        "vehicleClass",
        "maker",
        "registrationDate",
        "chassisNumber",
        "engineNumber"
    ];

    const missingFields = requiredFields.filter(
        field => !rcData[field]
    );

    if (missingFields.length > 0) {
        return {
            valid: false,
            message: "Some mandatory RC details could not be extracted.",
            missingFields
        };
    }

    // 4. All checks passed
    return {
        valid: true,
        message: "RC document validated successfully"
    };
}

module.exports = validateRC;
