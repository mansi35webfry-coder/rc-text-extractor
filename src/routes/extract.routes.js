
const express = require("express");
const router = express.Router();

const upload = require("../middleware/upload.middleware");
const extractText = require("../services/extraction.service");
const parseRC = require("../services/rc-parser.service");
const validateRC = require("../services/rc-validation.service");
const logger = require("../utils/logger");

// Detect actual file type using binary signature
async function detectFileType(buffer) {
    const { fileTypeFromBuffer } = await import("file-type");
    return await fileTypeFromBuffer(buffer);
}

router.post("/upload", upload.single("rc"), async (req, res) => {
    const requestId = req.requestId;

    try {
        // Step 1: Check uploaded file
        if (!req.file) {
            logger.warn("No file uploaded", { requestId });

            return res.status(400).json({
                success: false,
                message: "Please upload an RC file"
            });
        }

        logger.info("RC document upload started", { requestId });

        // Step 2: Verify actual file type
        const fileType = await detectFileType(req.file.buffer);

        const allowedTypes = [
            "application/pdf",
            "image/jpeg",
            "image/png"
        ];

        if (!fileType || !allowedTypes.includes(fileType.mime)) {
            logger.warn("Invalid file content uploaded", { requestId });

            return res.status(400).json({
                success: false,
                message: "Invalid file content. Please upload a genuine PDF, JPG or PNG."
            });
        }

        // Step 3: Check MIME type
        if (req.file.mimetype !== fileType.mime) {
            logger.warn("File MIME type mismatch detected", { requestId });

            return res.status(400).json({
                success: false,
                message: "File extension or MIME type does not match its actual content."
            });
        }

        logger.info("File type verification successful", { requestId });

        // Step 4: Extract text
        logger.info("Starting text extraction", { requestId });

        const extractedText = await extractText(
            req.file.buffer,
            fileType.mime
        );

        if (!extractedText || !extractedText.trim()) {
            logger.warn("No text could be extracted", { requestId });

            return res.status(422).json({
                success: false,
                message: "Could not extract text from the document"
            });
        }

        logger.info("Text extraction completed successfully", { requestId });

        // Step 5: Parse RC details
        const rcData = parseRC(extractedText);

        logger.info("RC data parsing completed", { requestId });

        // Step 6: Validate RC document
        const validation = validateRC(rcData, extractedText);

        if (!validation.valid) {

            // Identify successfully extracted fields
            const extractedFields = Object.keys(rcData).filter(
                field => rcData[field] !== null
            );

            logger.warn("RC document validation failed", {
                requestId,
                message: validation.message,
                missingFields: validation.missingFields || [],
                extractedFields
            });

            return res.status(422).json({
                success: false,
                message: validation.message,
                missingFields: validation.missingFields || [],
                data: rcData
            });
        }

        logger.info("RC document validation successful", { requestId });

        // Step 7: Calculate extraction summary
        const fields = Object.keys(rcData);

        const extractedFields = fields.filter(
            field => rcData[field] !== null
        );

        const missingFields = fields.filter(
            field => rcData[field] === null
        );

        // Step 8: Return successful response
        return res.status(200).json({
            success: true,
            message: validation.message,

            requestId,

            summary: {
                totalFields: fields.length,
                extractedCount: extractedFields.length,
                missingCount: missingFields.length
            },

            extractedFields,
            missingFields,
            data: rcData
        });

    } catch (error) {

        logger.error("Extraction failed", {
            requestId,
            message: error.message,
            stack: error.stack
        });

        return res.status(500).json({
            success: false,
            message: "Text extraction failed",
            requestId
        });
    }
});

module.exports = router;
