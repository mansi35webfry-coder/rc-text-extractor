
const { randomUUID } = require("crypto");

function requestIdMiddleware(req, res, next) {

    // Generate a unique ID for every request
    const requestId = randomUUID();

    // Attach ID to request object
    req.requestId = requestId;

    // Send ID back in response header
    res.setHeader("X-Request-ID", requestId);

    next();
}

module.exports = requestIdMiddleware;
