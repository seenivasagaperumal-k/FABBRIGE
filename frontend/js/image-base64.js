// =====================================================
// FABBRIDGE - BASE64 IMAGE HELPER
// Converts & compresses uploaded images to Base64 data URLs
// so they can be stored directly in Firestore without
// requiring Firebase Storage (Blaze plan / subscription).
// =====================================================

const ALLOWED_IMAGE_TYPES = [
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif"
];

const MAX_RAW_FILE_BYTES = 5 * 1024 * 1024; // 5 MB raw input limit
const MAX_DIMENSION = 1000; // px
const MAX_BASE64_LENGTH = 700 * 1024; // ~700 KB string (~safely below Firestore 1 MB doc limit)

/**
 * Strictly verify that a string is a safe Base64 image data URL.
 */
export function isSafeImageDataUrl(value) {
    if (typeof value !== "string") return false;
    return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value.trim());
}

/**
 * Format byte size into human-readable KB / MB.
 */
export function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Estimate byte size of a Base64 data URL payload.
 */
export function estimateDataUrlBytes(dataUrl) {
    if (!dataUrl || typeof dataUrl !== "string") return 0;
    const commaIdx = dataUrl.indexOf(",");
    const base64Part = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    return Math.ceil((base64Part.length * 3) / 4);
}

/**
 * Read a File as a Data URL using FileReader.
 */
function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Failed to read the selected image file."));
        reader.readAsDataURL(file);
    });
}

/**
 * Load an HTMLImageElement from a data URL.
 */
function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Unable to decode the selected image."));
        img.src = src;
    });
}

/**
 * Resize and compress an image file into a Firestore-safe Base64 data URL.
 *
 * @param {File} file
 * @returns {Promise<{ base64: string, name: string, type: string, originalSize: number, compressedSize: number }>}
 */
export async function convertImageToBase64(file) {
    if (!file) {
        throw new Error("No image file selected.");
    }

    const mimeType = String(file.type || "").toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
        throw new Error("Please upload a valid image file (JPG, PNG, WebP, or GIF).");
    }

    if (file.size > MAX_RAW_FILE_BYTES) {
        throw new Error("Image file is too large. Please select an image smaller than 5 MB.");
    }

    const rawDataUrl = await readFileAsDataURL(file);

    // If it's a small GIF or already very compact, keep original directly
    if (mimeType === "image/gif" && rawDataUrl.length <= MAX_BASE64_LENGTH) {
        return {
            base64: rawDataUrl,
            name: file.name || "image.gif",
            type: mimeType,
            originalSize: file.size,
            compressedSize: estimateDataUrlBytes(rawDataUrl)
        };
    }

    // If a PNG/WebP/JPEG is already tiny (< 220 KB Base64), keep it as-is to preserve crisp drawing lines
    if (rawDataUrl.length <= 220 * 1024 && isSafeImageDataUrl(rawDataUrl)) {
        return {
            base64: rawDataUrl,
            name: file.name || "image",
            type: mimeType,
            originalSize: file.size,
            compressedSize: estimateDataUrlBytes(rawDataUrl)
        };
    }

    // Otherwise resize & compress via Canvas so it fits comfortably in Firestore
    const img = await loadImage(rawDataUrl);
    let targetWidth = img.naturalWidth || img.width;
    let targetHeight = img.naturalHeight || img.height;

    if (targetWidth > MAX_DIMENSION || targetHeight > MAX_DIMENSION) {
        const scale = Math.min(MAX_DIMENSION / targetWidth, MAX_DIMENSION / targetHeight);
        targetWidth = Math.max(1, Math.round(targetWidth * scale));
        targetHeight = Math.max(1, Math.round(targetHeight * scale));
    }

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
        throw new Error("Your browser does not support image compression.");
    }

    let compressedDataUrl = "";
    const qualitySteps = [0.8, 0.7, 0.6, 0.5, 0.4];
    const scaleSteps = [1, 0.8, 0.65];

    for (const dimScale of scaleSteps) {
        canvas.width = Math.max(1, Math.round(targetWidth * dimScale));
        canvas.height = Math.max(1, Math.round(targetHeight * dimScale));
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        for (const quality of qualitySteps) {
            compressedDataUrl = canvas.toDataURL("image/jpeg", quality);
            if (compressedDataUrl.length <= MAX_BASE64_LENGTH) {
                break;
            }
        }
        if (compressedDataUrl.length <= MAX_BASE64_LENGTH) {
            break;
        }
    }

    if (!compressedDataUrl || compressedDataUrl.length > MAX_BASE64_LENGTH || !isSafeImageDataUrl(compressedDataUrl)) {
        throw new Error("Image is still too large after compression. Please choose a smaller image.");
    }

    // Pick smaller of original or compressed if original was somehow acceptable
    const finalDataUrl =
        rawDataUrl.length <= compressedDataUrl.length &&
        rawDataUrl.length <= MAX_BASE64_LENGTH &&
        isSafeImageDataUrl(rawDataUrl)
            ? rawDataUrl
            : compressedDataUrl;

    const finalType = finalDataUrl === rawDataUrl ? mimeType : "image/jpeg";

    return {
        base64: finalDataUrl,
        name: file.name || "image.jpg",
        type: finalType,
        originalSize: file.size,
        compressedSize: estimateDataUrlBytes(finalDataUrl)
    };
}

/**
 * Open a clean fullscreen lightbox overlay to view a Base64 drawing/image.
 */
export function openImageLightbox(dataUrl, title = "Drawing / Image") {
    if (!isSafeImageDataUrl(dataUrl)) return;

    const existing = document.getElementById("fbImageLightboxOverlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "fbImageLightboxOverlay";
    overlay.style.cssText = [
        "position: fixed",
        "inset: 0",
        "z-index: 99999",
        "background: rgba(15, 23, 42, 0.85)",
        "backdrop-filter: blur(4px)",
        "display: flex",
        "flex-direction: column",
        "align-items: center",
        "justify-content: center",
        "padding: 20px",
        "box-sizing: border-box"
    ].join(";");

    const header = document.createElement("div");
    header.style.cssText = [
        "width: 100%",
        "max-width: 960px",
        "display: flex",
        "align-items: center",
        "justify-content: space-between",
        "color: #ffffff",
        "margin-bottom: 12px",
        "font-family: inherit",
        "gap: 12px"
    ].join(";");

    const titleEl = document.createElement("span");
    titleEl.textContent = title || "Drawing / Image";
    titleEl.style.cssText = "font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";

    const actions = document.createElement("div");
    actions.style.cssText = "display: flex; align-items: center; gap: 8px; flex-shrink: 0;";

    const downloadLink = document.createElement("a");
    downloadLink.href = dataUrl;
    downloadLink.download = title || "requirement-image";
    downloadLink.textContent = "Download";
    downloadLink.style.cssText = [
        "color: #ffffff",
        "background: #2563eb",
        "text-decoration: none",
        "padding: 6px 12px",
        "border-radius: 6px",
        "font-size: 12.5px",
        "font-weight: 600"
    ].join(";");

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.setAttribute("aria-label", "Close image preview");
    closeBtn.style.cssText = [
        "background: rgba(255,255,255,0.15)",
        "color: #ffffff",
        "border: none",
        "width: 32px",
        "height: 32px",
        "border-radius: 6px",
        "font-size: 20px",
        "line-height: 1",
        "cursor: pointer",
        "display: flex",
        "align-items: center",
        "justify-content: center"
    ].join(";");

    actions.appendChild(downloadLink);
    actions.appendChild(closeBtn);
    header.appendChild(titleEl);
    header.appendChild(actions);

    const imgWrap = document.createElement("div");
    imgWrap.style.cssText = [
        "max-width: 960px",
        "max-height: calc(100vh - 100px)",
        "background: #ffffff",
        "border-radius: 10px",
        "padding: 8px",
        "box-shadow: 0 20px 50px rgba(0,0,0,0.45)",
        "display: flex",
        "align-items: center",
        "justify-content: center",
        "overflow: auto"
    ].join(";");

    const imgEl = document.createElement("img");
    imgEl.src = dataUrl;
    imgEl.alt = title || "Drawing / Image";
    imgEl.style.cssText = "max-width: 100%; max-height: calc(100vh - 120px); object-fit: contain; display: block; border-radius: 6px;";

    imgWrap.appendChild(imgEl);
    overlay.appendChild(header);
    overlay.appendChild(imgWrap);

    const close = () => {
        overlay.remove();
        document.removeEventListener("keydown", onKeyDown);
    };

    const onKeyDown = (e) => {
        if (e.key === "Escape") close();
    };

    closeBtn.addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) close();
    });
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(overlay);
}
