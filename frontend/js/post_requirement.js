// =====================================================
// FABBRIDGE - POST REQUIREMENT
// Category-based requirement posting with subcategory support
// =====================================================

import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import {
    collection,
    addDoc
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
import { getSubcategoriesForCategory } from "./categories.js";
import { notifyMatchingCompaniesForRequirement } from "./notification-service.js";
import { convertImageToBase64, formatFileSize } from "./image-base64.js";

const form = document.getElementById("requirementForm");
const categorySelect = document.getElementById("category");
const subcategorySelect = document.getElementById("subcategory");
const subHelperText = document.getElementById("subHelperText");
const submitBtn = document.getElementById("submitBtn");
const drawingInput = document.getElementById("drawing");
const drawingPreview = document.getElementById("drawingPreview");
const drawingPreviewImg = document.getElementById("drawingPreviewImg");
const drawingFileName = document.getElementById("drawingFileName");
const drawingFileSize = document.getElementById("drawingFileSize");
const removeDrawingBtn = document.getElementById("removeDrawingBtn");

let isSubmitting = false;
let selectedDrawingData = null;

function clearDrawingSelection() {
    selectedDrawingData = null;
    if (drawingInput) drawingInput.value = "";
    if (drawingPreview) drawingPreview.style.display = "none";
    if (drawingPreviewImg) drawingPreviewImg.src = "";
    if (drawingFileName) drawingFileName.textContent = "";
    if (drawingFileSize) drawingFileSize.textContent = "";
}

if (drawingInput) {
    drawingInput.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) {
            clearDrawingSelection();
            return;
        }

        try {
            if (drawingFileName) drawingFileName.textContent = "Processing image...";
            if (drawingFileSize) drawingFileSize.textContent = "";
            if (drawingPreview) drawingPreview.style.display = "flex";
            if (drawingPreviewImg) drawingPreviewImg.style.display = "none";

            const converted = await convertImageToBase64(file);
            selectedDrawingData = converted;

            if (drawingPreviewImg) {
                drawingPreviewImg.src = converted.base64;
                drawingPreviewImg.style.display = "block";
            }
            if (drawingFileName) drawingFileName.textContent = converted.name;
            if (drawingFileSize) {
                drawingFileSize.textContent =
                    converted.compressedSize < converted.originalSize
                        ? `${formatFileSize(converted.compressedSize)} (compressed from ${formatFileSize(converted.originalSize)})`
                        : formatFileSize(converted.compressedSize);
            }
        } catch (err) {
            console.error("Image conversion error:", err);
            alert(err.message || "Could not process the selected image.");
            clearDrawingSelection();
        }
    });
}

if (removeDrawingBtn) {
    removeDrawingBtn.addEventListener("click", clearDrawingSelection);
}

// =====================================================
// DYNAMIC SUBCATEGORY POPULATION
// =====================================================

function updateSubcategories(selectedCategory) {
    if (!subcategorySelect) return;

    // Reset subcategory selection when category changes
    subcategorySelect.innerHTML = "";

    if (!selectedCategory) {
        subcategorySelect.disabled = true;
        const defaultOption = document.createElement("option");
        defaultOption.value = "";
        defaultOption.textContent = "Select Category First";
        subcategorySelect.appendChild(defaultOption);
        if (subHelperText) subHelperText.textContent = "(Select category first)";
        return;
    }

    const subcategories = getSubcategoriesForCategory(selectedCategory);

    // Default prompt option
    const promptOption = document.createElement("option");
    promptOption.value = "";
    promptOption.textContent = "Select Subcategory (Optional)";
    subcategorySelect.appendChild(promptOption);

    if (subcategories && subcategories.length > 0) {
        subcategories.forEach((sub) => {
            const opt = document.createElement("option");
            opt.value = sub;
            opt.textContent = sub;
            subcategorySelect.appendChild(opt);
        });
        subcategorySelect.disabled = false;
        if (subHelperText) subHelperText.textContent = `(${subcategories.length} available)`;
    } else {
        // Fallback option
        const opt = document.createElement("option");
        opt.value = "Other";
        opt.textContent = "Other";
        subcategorySelect.appendChild(opt);
        subcategorySelect.disabled = false;
        if (subHelperText) subHelperText.textContent = "(Optional)";
    }
}

if (categorySelect) {
    categorySelect.addEventListener("change", (e) => {
        updateSubcategories(e.target.value);
    });
}

// =====================================================
// AUTHENTICATION & FORM SUBMISSION
// =====================================================

onAuthStateChanged(auth, (user) => {
    if (!user) {
        alert("Please login first!");
        window.location.replace("login.html");
        return;
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        if (isSubmitting) return;

        const title = document.getElementById("title").value.trim();
        const category = categorySelect.value.trim();
        const subcategory = subcategorySelect ? subcategorySelect.value.trim() : "";
        const description = document.getElementById("description").value.trim();
        const quantity = document.getElementById("quantity").value.trim();
        const budget = document.getElementById("budget").value.trim();
        const deadline = document.getElementById("deadline").value.trim();

        // Validation
        if (!title || !category || !description || !quantity || !budget || !deadline) {
            alert("Please fill in all required fields.");
            return;
        }

        try {
            isSubmitting = true;
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = "Posting Requirement...";
            }

            const requirementPayload = {
                userId: user.uid,
                customerEmail: user.email || "",
                title,
                category,
                subcategory: subcategory || "",
                description,
                quantity,
                budget,
                deadline,
                status: "Pending",
                createdAt: new Date().toISOString()
            };

            if (selectedDrawingData && selectedDrawingData.base64) {
                requirementPayload.drawingImage = selectedDrawingData.base64;
                requirementPayload.drawingName = selectedDrawingData.name || "";
                requirementPayload.drawingType = selectedDrawingData.type || "";
            }

            const docRef = await addDoc(collection(db, "requirements"), requirementPayload);

            // Automatically notify approved, active companies with matching specializations
            try {
                await notifyMatchingCompaniesForRequirement({
                    requirementId: docRef.id,
                    requirementData: requirementPayload,
                    posterUserId: user.uid
                });
            } catch (notifyErr) {
                console.warn("Company matching notification warning:", notifyErr);
            }

            alert("Requirement Posted Successfully!");

            form.reset();
            clearDrawingSelection();
            updateSubcategories("");

            window.location.href = "projects.html";
        } catch (error) {
            console.error("Error posting requirement:", error);
            alert("Failed to post requirement: " + error.message);
        } finally {
            isSubmitting = false;
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = "Submit Requirement";
            }
        }
    });
});

// Prevent back button from showing protected page after logout
window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
        onAuthStateChanged(auth, (user) => {
            if (!user) window.location.replace("login.html");
        });
    }
});
