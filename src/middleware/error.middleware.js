
function errorHandler(err, req, res, next) {

    console.error("Error:", err.message);

    // Multer file size error
    if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
            success: false,
            message: "File is too large. Maximum allowed size is 5 MB."
        });
    }

    // Unsupported file type
    if (err.message === "Only PDF, JPG and PNG files are allowed") {
        return res.status(400).json({
            success: false,
            message: err.message
        });
    }

    // Other errors
    return res.status(500).json({
        success: false,
        message: "Something went wrong on the server."
    });
}

module.exports = errorHandler;
