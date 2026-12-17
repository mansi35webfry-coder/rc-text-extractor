
const {
    createCanvas,
    DOMMatrix,
    ImageData,
    Path2D
} = require("@napi-rs/canvas");

// Make canvas APIs available globally for PDF.js
globalThis.DOMMatrix = DOMMatrix;
globalThis.ImageData = ImageData;
globalThis.Path2D = Path2D;

async function pdfToImages(fileBuffer) {

    // Load PDF.js (ES module)
    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");

    // Load PDF from uploaded buffer
    const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(fileBuffer),
        useSystemFonts: true
    });

    const pdf = await loadingTask.promise;
    console.log("Total PDF pages:", pdf.numPages);

    const images = [];

    // Process every page
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {

        const page = await pdf.getPage(pageNumber);

        // Increase scale for better OCR quality
        const viewport = page.getViewport({ scale: 2 });

        // Create canvas
        const canvas = createCanvas(
            Math.ceil(viewport.width),
            Math.ceil(viewport.height)
        );

        const context = canvas.getContext("2d");

        // Render PDF page onto canvas
      console.log("Starting PDF page rendering...");

await page.render({
    canvasContext: context,
    viewport: viewport
}).promise;

console.log("PDF page rendered successfully!");

        // Convert canvas into PNG buffer
        const imageBuffer = canvas.toBuffer("image/png");

        images.push(imageBuffer);
        console.log("Image buffer size:", imageBuffer.length);

        console.log(`PDF page ${pageNumber} converted successfully`);
    }

    await pdf.destroy();

    return images;
}

module.exports = pdfToImages;
