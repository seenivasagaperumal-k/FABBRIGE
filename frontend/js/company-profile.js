import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

import {
    doc,
    getDoc,
    collection,
    query,
    where,
    getDocs
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

import {
    extractSpecializations,
    getCategoryIcon,
    isCompanyAccount,
    isApprovedActiveCompany
} from "./categories.js";
import { isSafeImageDataUrl, openImageLightbox } from "./image-base64.js";


// ==================================================
// GET USER ID
// ==================================================

const params = new URLSearchParams(window.location.search);
const userId = params.get("userId");


// ==================================================
// HTML ELEMENTS
// ==================================================

const companyName = document.getElementById("companyName");
const companyOwner = document.getElementById("companyOwner");
const companyEmail = document.getElementById("companyEmail");
const companyAvatar = document.getElementById("companyAvatar");
const verifiedBadge = document.getElementById("verifiedBadge");
const specializationTags = document.getElementById("specializationTags");
const profileHeaderActions = document.getElementById("profileHeaderActions");
const callCompanyBtn = document.getElementById("callCompanyBtn");
const emailCompanyBtn = document.getElementById("emailCompanyBtn");
const phone = document.getElementById("phone");
const locationEl = document.getElementById("location");
const companyType = document.getElementById("companyType");
const about = document.getElementById("about");
const productsContainer = document.getElementById("productsContainer");
const servicesContainer = document.getElementById("servicesContainer");
const companyProfileContent = document.getElementById("companyProfileContent");
const companyNotFound = document.getElementById("companyNotFound");
const notFoundTitle = document.getElementById("notFoundTitle");
const notFoundMessage = document.getElementById("notFoundMessage");
const dashboardNavLink = document.getElementById("dashboardNavLink");
const dashboardSearch = document.getElementById("dashboardSearch");

let loadedCompany = null;


// ==================================================
// TOPBAR SEARCH REDIRECT
// ==================================================

if (dashboardSearch) {
    dashboardSearch.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            const q = dashboardSearch.value.trim();
            window.location.href = q
                ? `companies.html?q=${encodeURIComponent(q)}`
                : "companies.html";
        }
    });
}


// ==================================================
// AUTH ROLE LINK & INITIAL LOAD
// ==================================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("login.html");
        return;
    }

    try {
        const currentUserSnap = await getDoc(doc(db, "users", user.uid));
        if (currentUserSnap.exists() && isCompanyAccount(currentUserSnap.data())) {
            if (dashboardNavLink) {
                dashboardNavLink.href = "dashboard.html";
            }
        }
    } catch (err) {
        console.warn("Unable to resolve current user role:", err);
    }

    if (!userId) {
        showNotFound("No company selected", "Please search and select a company from the directory to view its profile.");
        return;
    }

    await loadCompany();
});


// ==================================================
// HELPERS
// ==================================================

function showNotFound(title, message) {
    if (companyProfileContent) companyProfileContent.style.display = "none";
    if (companyNotFound) companyNotFound.style.display = "block";
    if (notFoundTitle) notFoundTitle.textContent = title;
    if (notFoundMessage) notFoundMessage.textContent = message;
}

function getInitials(name) {
    const words = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return "🏭";
}

function safe(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}


// ==================================================
// LOAD COMPANY
// ==================================================

async function loadCompany() {
    try {
        const userRef = doc(db, "users", userId);
        const userSnapshot = await getDoc(userRef);

        if (!userSnapshot.exists()) {
            showNotFound("Company not found", "This company profile does not exist or may have been removed.");
            return;
        }

        const data = userSnapshot.data() || {};

        const displayName =
            data.companyName ||
            data.company ||
            data.businessName ||
            data.organizationName ||
            "Company";

        const ownerName =
            data.ownerName ||
            data.name ||
            data.fullName ||
            data.username ||
            "Company Owner";

        const emailVal = (data.email || "").trim();
        const phoneVal = (data.phone || data.phoneNumber || "").trim();
        const locationVal = (
            data.address ||
            data.fullAddress ||
            data.companyAddress ||
            data.location ||
            data.city ||
            ""
        ).trim();

        const companySpecs = extractSpecializations(data);
        const verified = isApprovedActiveCompany(data);

        loadedCompany = {
            companyName: displayName,
            ownerName,
            email: emailVal,
            phone: phoneVal,
            location: locationVal
        };

        document.title = `${displayName} | FabBridge`;

        if (companyName) companyName.textContent = displayName;
        if (companyOwner) companyOwner.textContent = ownerName;
        if (companyEmail) companyEmail.textContent = emailVal || "Email not available";
        if (phone) phone.textContent = phoneVal || "Not available";
        if (locationEl) locationEl.textContent = locationVal || "Address not available";
        if (companyAvatar) companyAvatar.textContent = getInitials(displayName);

        if (verifiedBadge) {
            verifiedBadge.style.display = verified ? "inline-flex" : "none";
        }

        if (companyType) {
            companyType.textContent =
                companySpecs.length > 0
                    ? companySpecs.join(", ")
                    : (data.companyType || data.type || "Manufacturing");
        }

        if (specializationTags) {
            specializationTags.innerHTML = companySpecs
                .map((spec) => `<span class="cp-spec-tag">${getCategoryIcon(spec)} ${safe(spec)}</span>`)
                .join("");
        }

        if (about) {
            about.textContent = data.about || "About information not added.";
        }

        // Direct contact buttons
        let hasAction = false;
        if (callCompanyBtn && phoneVal) {
            callCompanyBtn.href = `tel:${phoneVal.replace(/\s+/g, "")}`;
            callCompanyBtn.style.display = "inline-flex";
            hasAction = true;
        }
        if (emailCompanyBtn && emailVal) {
            emailCompanyBtn.href = `mailto:${emailVal}?subject=${encodeURIComponent(`Business Inquiry - ${displayName}`)}`;
            emailCompanyBtn.style.display = "inline-flex";
            hasAction = true;
        }
        if (profileHeaderActions && hasAction) {
            profileHeaderActions.style.display = "flex";
        }

        await Promise.all([loadProducts(), loadServices()]);
    } catch (error) {
        console.error("Company profile error:", error);
        showNotFound("Unable to load company", "An error occurred while fetching this company profile. Please try again.");
    }
}


// ==================================================
// LOAD PRODUCTS
// ==================================================

async function loadProducts() {
    if (!productsContainer) return;

    try {
        const productsQuery = query(
            collection(db, "products"),
            where("userId", "==", userId)
        );
        const snapshot = await getDocs(productsQuery);

        if (snapshot.empty) {
            productsContainer.innerHTML = `
                <p class="empty-message">
                    No products added by this company.
                </p>
            `;
            return;
        }

        productsContainer.innerHTML = "";

        snapshot.forEach((productDoc) => {
            const product = productDoc.data() || {};
            const card = document.createElement("div");
            card.className = "product-card";

            const hasProductImage = isSafeImageDataUrl(product.productImage);
            const productImageHtml = hasProductImage
                ? `<div class="company-product-image-wrap" style="width:100%;height:160px;margin-bottom:12px;border-radius:8px;overflow:hidden;border:1px solid #e2e8f0;background:#f8fafc;cursor:pointer;" title="Click to view full size"><img src="${product.productImage}" alt="${safe(product.productName || "Product")}" style="width:100%;height:100%;object-fit:cover;display:block;"></div>`
                : "";

            card.innerHTML = `
                ${productImageHtml}
                <h3>📦 ${safe(product.productName || "Product")}</h3>
                <p>${safe(product.description || "No description available.")}</p>
                <p><strong>Category:</strong> ${safe(product.category || "Other")}</p>
                <p><strong>Price:</strong> ₹${safe(product.price ?? "Not available")}</p>
                <p><strong>Quantity:</strong> ${safe(product.quantity ?? "Not available")}</p>
            `;

            if (hasProductImage) {
                const imgWrap = card.querySelector(".company-product-image-wrap");
                if (imgWrap) {
                    imgWrap.addEventListener("click", () => {
                        openImageLightbox(
                            product.productImage,
                            product.productImageName || product.productName || "Product Image"
                        );
                    });
                }
            }

            productsContainer.appendChild(card);
        });
    } catch (error) {
        console.error("Product loading error:", error);
        productsContainer.innerHTML = `
            <p class="empty-message">Unable to load products.</p>
        `;
    }
}


// ==================================================
// LOAD SERVICES
// ==================================================

async function loadServices() {
    if (!servicesContainer) return;

    try {
        const servicesQuery = query(
            collection(db, "services"),
            where("userId", "==", userId)
        );
        const snapshot = await getDocs(servicesQuery);

        if (snapshot.empty) {
            servicesContainer.innerHTML = `
                <p class="empty-message">
                    No services added by this company.
                </p>
            `;
            return;
        }

        servicesContainer.innerHTML = "";

        snapshot.forEach((serviceDoc) => {
            const service = serviceDoc.data() || {};
            const card = document.createElement("div");
            card.className = "service-card";

            card.innerHTML = `
                <h3>🛠️ ${safe(service.serviceName || "Service")}</h3>
                <p>${safe(service.description || "No description available.")}</p>
                <p><strong>Category:</strong> ${safe(service.category || "Other")}</p>
                <p><strong>Price:</strong> ₹${safe(service.price ?? "Not available")}</p>
                <div style="margin-top: auto; padding-top: 14px; border-top: 1px solid #e2e8f0;">
                    <button type="button" class="contact-btn" style="width: 100%;">
                        📞 Contact for Service
                    </button>
                </div>
            `;

            const contactBtn = card.querySelector(".contact-btn");
            if (contactBtn) {
                contactBtn.addEventListener("click", () => {
                    openContactModal(
                        service.serviceName || "Service",
                        service.category || "General",
                        service.price
                    );
                });
            }

            servicesContainer.appendChild(card);
        });
    } catch (error) {
        console.error("Service loading error:", error);
        servicesContainer.innerHTML = `
            <p class="empty-message">Unable to load services.</p>
        `;
    }
}


// ==================================================
// CONTACT MODAL
// ==================================================

function openContactModal(serviceName, category, price) {
    const existing = document.getElementById("cpContactModal");
    if (existing) existing.remove();

    const company = loadedCompany || {};
    const phoneVal = company.phone || "";
    const emailVal = company.email || "";
    const locVal = company.location || "";
    const priceText = price !== undefined && price !== null && price !== "" ? ` · ₹${safe(price)}` : "";

    const overlay = document.createElement("div");
    overlay.id = "cpContactModal";
    overlay.className = "cp-modal-overlay";

    overlay.innerHTML = `
        <div class="cp-modal-box" role="dialog" aria-modal="true">
            <button type="button" class="cp-modal-close" aria-label="Close">&times;</button>
            <h3>${safe(serviceName)}</h3>
            <p class="cp-modal-sub">${safe(company.companyName || "Company")} · ${safe(category)}${priceText}</p>

            <div class="cp-contact-row">
                <div>
                    <div class="cp-contact-row-label">Phone</div>
                    <div class="cp-contact-row-val">${safe(phoneVal || "Not provided")}</div>
                </div>
                ${phoneVal ? `<a class="cp-contact-link" href="tel:${safe(phoneVal.replace(/\s+/g, ""))}">Call</a>` : ""}
            </div>

            <div class="cp-contact-row">
                <div>
                    <div class="cp-contact-row-label">Email</div>
                    <div class="cp-contact-row-val">${safe(emailVal || "Not provided")}</div>
                </div>
                ${emailVal ? `<a class="cp-contact-link" href="mailto:${safe(emailVal)}?subject=${encodeURIComponent(`Inquiry regarding ${serviceName}`)}">Email</a>` : ""}
            </div>

            <div class="cp-contact-row">
                <div>
                    <div class="cp-contact-row-label">Location</div>
                    <div class="cp-contact-row-val">${safe(locVal || "Not provided")}</div>
                </div>
            </div>
        </div>
    `;

    const closeBtn = overlay.querySelector(".cp-modal-close");
    closeBtn.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.remove();
    });

    document.body.appendChild(overlay);
}

window.openContactModalForProfile = openContactModal;
