
const express = require("express");
const app = express();

// Format JSON responses with four-space indentation for readability.
app.set("json spaces", 4);

const extractRoutes = require("./routes/extract.routes");
const errorHandler = require("./middleware/error.middleware");
const requestIdMiddleware = require("./middleware/request-id.middleware");
const logger = require("./utils/logger");

app.use(express.json());

// Generate a unique ID for every request
app.use(requestIdMiddleware);

// Log incoming requests with their request ID
app.use((req, res, next) => {
    logger.info("Incoming request", {
        requestId: req.requestId,
        method: req.method,
        url: req.url
    });

    next();
});

// Register routes
app.use("/api/rc", extractRoutes);

// Global error handler
app.use(errorHandler);

const PORT = 5000;

app.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
});
