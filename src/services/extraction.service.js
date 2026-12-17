
const Tesseract = require("tesseract.js");
const sharp = require("sharp");

const pdfToImages = require("./pdf-to-images.service");

async function extractText(fileBuffer, mimeType) {
    let images = [];

    // Step 1: Convert PDF pages into images
    if (mimeType === "application/pdf") {
        console.log("PDF detected. Converting pages into images...");
        images = await pdfToImages(fileBuffer);
    } else {
        images = [fileBuffer];
    }

    // Step 2: Create OCR worker
    const worker = await Tesseract.createWorker("eng+hin");

    try {
        let extractedText = "";

        // Step 3: Process each image
        for (let i = 0; i < images.length; i++) {

            console.log(`Preprocessing page ${i + 1}`);

            // Step 4: Improve image quality
            const processedImage = await sharp(images[i])
                .rotate()
                .resize({
                    width: 2000,
                    withoutEnlargement: true
                })
                .grayscale()
                .normalize()
                .sharpen()
                .png()
                .toBuffer();

            // Step 5: Perform OCR
            console.log(`Extracting text from page/image ${i + 1}`);

            const result = await worker.recognize(processedImage);

            extractedText += result.data.text + "\n";
        }

        return extractedText;

    } finally {
        await worker.terminate();
    }
}

module.exports = extractText;
