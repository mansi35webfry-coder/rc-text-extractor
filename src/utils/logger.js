
const winston = require("winston");

const logger = winston.createLogger({
    level: "info",

    format: winston.format.combine(
        winston.format.timestamp({
            format: "YYYY-MM-DD HH:mm:ss"
        }),

        winston.format.errors({
            stack: true
        }),

        winston.format.json()
    ),

    transports: [
        // Display logs in terminal
        new winston.transports.Console(),

        // Store all logs in application.log
        new winston.transports.File({
            filename: "logs/application.log"
        }),

        // Store only errors in error.log
        new winston.transports.File({
            filename: "logs/error.log",
            level: "error"
        })
    ]
});

module.exports = logger;
