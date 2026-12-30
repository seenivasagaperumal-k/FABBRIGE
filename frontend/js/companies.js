// =====================================================
// FABBRIDGE - FIND COMPANIES DIRECTORY
// Search, filter by specialization / verification, and view company profiles
// =====================================================

import { auth, db } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";
import {
    collection,
    getDocs,
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

import {
    MANUFACTURING_CATEGORIES,
    extractSpecializations,
    getCategoryIcon,
    isCompanyAccount,
    isApprovedActiveCompany,
    companyMatchesCategory
} from "./categories.js";

// =====================================================
// DOM ELEMENTS
// =====================================================

const companiesGrid = document.getElementById("companiesGrid");
const searchInput = document.getElementById("companyDirectorySearch");
const dashboardSearch = document.getElementById("dashboardSearch");
const clearSearchBtn = document.getElementById("clearCompanySearchBtn");
const categoryFilter = document.getElementById("categoryFilter");
const verifiedOnlyToggle = document.getElementById("verifiedOnlyToggle");
const resetFiltersBtn = document.getElementById("resetFiltersBtn");
const resultsCountText = document.getElementById("resultsCountText");
const totalCompaniesCount = document.getElementById("totalCompaniesCount");
const verifiedCompaniesCount = document.getElementById("verifiedCompaniesCount");
const dashboardNavLink = document.getElementById("dashboardNavLink");

// =====================================================
// STATE
// =====================================================

let allCompanies = [];
let activeSearch = "";
let activeCategory = "all";
let verifiedOnly = false;

// =====================================================
// INITIALIZE FILTERS & URL PARAMS
// =====================================================

function populateCategoryOptions() {
    if (!categoryFilter) return;
    MANUFACTURING_CATEGORIES.forEach((cat) => {
        const option = document.createElement("option");
        option.value = cat.name;
        option.textContent = `${cat.icon} ${cat.name}`;
        categoryFilter.appendChild(option);
    });
}

function applyInitialUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const cat = params.get("category");
    if (q) {
        activeSearch = q.trim().toLowerCase();
        if (searchInput) searchInput.value = q.trim();
        if (dashboardSearch) dashboardSearch.value = q.trim();
    }
    if (cat && categoryFilter) {
        const match = MANUFACTURING_CATEGORIES.find(
            (c) => c.name.toLowerCase() === cat.trim().toLowerCase()
        );
        if (match) {
            activeCategory = match.name;
            categoryFilter.value = match.name;
        }
    }
    syncFilterControls();
}

populateCategoryOptions();
applyInitialUrlParams();

// =====================================================
// AUTH & LOAD
// =====================================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("login.html");
        return;
    }

    try {
        const userSnap = await getDoc(doc(db, "users", user.uid));
        if (userSnap.exists() && isCompanyAccount(userSnap.data())) {
            if (dashboardNavLink) {
                dashboardNavLink.href = "dashboard.html";
            }
        }
    } catch (err) {
        console.warn("Unable to resolve current user role:", err);
    }

    await loadCompanies();
});

// =====================================================
// FETCH COMPANIES FROM FIRESTORE
// =====================================================

const EXCLUDED_STATUSES = new Set(["rejected", "suspended", "inactive", "disabled"]);

async function loadCompanies() {
    try {
        const snapshot = await getDocs(collection(db, "users"));
        const companies = [];

        snapshot.forEach((userDoc) => {
            const data = userDoc.data() || {};

            // Strictly exclude customers & admins
            if (!isCompanyAccount(data)) return;

            // Exclude explicitly rejected / suspended / inactive accounts
            const status = String(data.status || "").trim().toLowerCase();
            if (
                EXCLUDED_STATUSES.has(status) ||
                data.suspended === true ||
                data.isSuspended === true ||
                data.active === false ||
                data.isActive === false
            ) {
                return;
            }

            const companyName = (
                data.companyName ||
                data.company ||
                data.businessName ||
                data.business_name ||
                data.organizationName ||
                data.organization ||
                ""
            ).trim();

            if (!companyName) return;

            const verified = isApprovedActiveCompany(data);
            const specializations = extractSpecializations(data);

            companies.push({
                id: userDoc.id,
                raw: data,
                companyName,
                ownerName: (data.ownerName || data.name || data.fullName || data.username || "").trim(),
                email: (data.email || "").trim(),
                phone: (data.phone || data.phoneNumber || "").trim(),
                location: (data.address || data.fullAddress || data.companyAddress || data.location || data.city || "").trim(),
                about: (data.about || "").trim(),
                companyType: (data.companyType || data.type || "").trim(),
                specializations,
                verified,
                status
            });
        });

        // Verified companies first, then alphabetical
        companies.sort((a, b) => {
            if (a.verified !== b.verified) return a.verified ? -1 : 1;
            return a.companyName.localeCompare(b.companyName);
        });

        allCompanies = companies;

        if (totalCompaniesCount) {
            totalCompaniesCount.textContent = companies.length;
        }
        if (verifiedCompaniesCount) {
            verifiedCompaniesCount.textContent = companies.filter((c) => c.verified).length;
        }

        renderCompanies();
    } catch (error) {
        console.error("Error loading companies:", error);
        if (resultsCountText) {
            resultsCountText.textContent = "Unable to load companies.";
        }
        if (companiesGrid) {
            companiesGrid.innerHTML = `
                <div class="companies-state">
                    <div class="state-icon">⚠️</div>
                    <h3>Unable to load companies</h3>
                    <p>Please check your connection and refresh the page.</p>
                </div>
            `;
        }
    }
}

// =====================================================
// FILTER & RENDER
// =====================================================

function renderCompanies() {
    if (!companiesGrid) return;

    const filtered = allCompanies.filter((company) => {
        if (verifiedOnly && !company.verified) return false;

        if (activeCategory !== "all") {
            const matchesCat =
                companyMatchesCategory(company.raw, activeCategory) ||
                company.companyType.toLowerCase().includes(activeCategory.toLowerCase());
            if (!matchesCat) return false;
        }

        if (activeSearch) {
            const haystack = [
                company.companyName,
                company.ownerName,
                company.email,
                company.phone,
                company.location,
                company.about,
                company.companyType,
                ...company.specializations
            ]
                .join(" ")
                .toLowerCase();

            if (!haystack.includes(activeSearch)) return false;
        }

        return true;
    });

    if (resultsCountText) {
        const total = allCompanies.length;
        const shown = filtered.length;
        if (activeSearch || activeCategory !== "all" || verifiedOnly) {
            resultsCountText.textContent = `Showing ${shown} of ${total} ${total === 1 ? "company" : "companies"}`;
        } else {
            resultsCountText.textContent = `${total} manufacturing ${total === 1 ? "company" : "companies"} available`;
        }
    }

    if (filtered.length === 0) {
        const hasFilters = Boolean(activeSearch || activeCategory !== "all" || verifiedOnly);
        companiesGrid.innerHTML = `
            <div class="companies-state">
                <div class="state-icon">${hasFilters ? "🔍" : "🏭"}</div>
                <h3>No companies found</h3>
                <p>${
                    hasFilters
                        ? "Try a different company name, location, or clear your filters."
                        : "No manufacturing companies are registered yet."
                }</p>
            </div>
        `;
        return;
    }

    companiesGrid.innerHTML = "";

    filtered.forEach((company) => {
        const initials = getInitials(company.companyName);
        const card = document.createElement("article");
        card.className = "dir-company-card";

        const badgeHtml = company.verified
            ? `<span class="verified-badge is-verified">✓ Verified</span>`
            : `<span class="verified-badge is-pending">Unverified</span>`;

        const specsToShow = company.specializations.slice(0, 3);
        const extraSpecsCount = company.specializations.length - specsToShow.length;

        const specsHtml = specsToShow.length > 0
            ? `
                <div class="dir-card-specs">
                    ${specsToShow
                        .map((spec) => `<span class="spec-chip">${getCategoryIcon(spec)} ${escapeHTML(spec)}</span>`)
                        .join("")}
                    ${extraSpecsCount > 0 ? `<span class="spec-chip muted">+${extraSpecsCount} more</span>` : ""}
                </div>
            `
            : `<div class="dir-card-specs"><span class="spec-chip muted">🏭 ${escapeHTML(company.companyType || "Manufacturing")}</span></div>`;

        const aboutHtml = company.about
            ? `<p class="dir-card-about">${escapeHTML(company.about)}</p>`
            : "";

        card.innerHTML = `
            <div class="dir-card-top">
                <div class="dir-company-avatar" aria-hidden="true">${escapeHTML(initials)}</div>
                <div class="dir-card-title-wrap">
                    <div class="dir-card-title-row">
                        <h2 class="dir-company-name">${escapeHTML(company.companyName)}</h2>
                        ${badgeHtml}
                    </div>
                    ${company.ownerName ? `<p class="dir-company-owner">👤 ${escapeHTML(company.ownerName)}</p>` : ""}
                </div>
            </div>

            ${specsHtml}
            ${aboutHtml}

            <div class="dir-card-meta">
                <div class="dir-meta-row" title="${escapeHTML(company.location || "Location not added")}">
                    <span>📍</span>
                    <span>${escapeHTML(company.location || "Location not added")}</span>
                </div>
                ${company.phone ? `
                    <div class="dir-meta-row">
                        <span>📞</span>
                        <span>${escapeHTML(company.phone)}</span>
                    </div>
                ` : ""}
                ${company.email ? `
                    <div class="dir-meta-row" title="${escapeHTML(company.email)}">
                        <span>📧</span>
                        <span>${escapeHTML(company.email)}</span>
                    </div>
                ` : ""}
            </div>

            <div class="dir-card-footer">
                <a
                    href="company-profile.html?userId=${encodeURIComponent(company.id)}"
                    class="dir-view-btn"
                >
                    🏢 View Company Profile &rarr;
                </a>
            </div>
        `;

        companiesGrid.appendChild(card);
    });
}

// =====================================================
// EVENTS
// =====================================================

function syncFilterControls() {
    if (clearSearchBtn) {
        clearSearchBtn.style.display = activeSearch ? "flex" : "none";
    }
    if (resetFiltersBtn) {
        const hasAny = Boolean(activeSearch || activeCategory !== "all" || verifiedOnly);
        resetFiltersBtn.style.display = hasAny ? "inline-flex" : "none";
    }
}

function handleSearchChange(rawValue, source) {
    const clean = rawValue.trim();
    activeSearch = clean.toLowerCase();
    if (source !== "main" && searchInput) searchInput.value = clean;
    if (source !== "topbar" && dashboardSearch) dashboardSearch.value = clean;
    syncFilterControls();
    renderCompanies();
}

if (searchInput) {
    searchInput.addEventListener("input", () => handleSearchChange(searchInput.value, "main"));
}

if (dashboardSearch) {
    dashboardSearch.addEventListener("input", () => handleSearchChange(dashboardSearch.value, "topbar"));
}

if (clearSearchBtn) {
    clearSearchBtn.addEventListener("click", () => {
        if (searchInput) searchInput.value = "";
        if (dashboardSearch) dashboardSearch.value = "";
        activeSearch = "";
        syncFilterControls();
        renderCompanies();
        if (searchInput) searchInput.focus();
    });
}

if (categoryFilter) {
    categoryFilter.addEventListener("change", () => {
        activeCategory = categoryFilter.value || "all";
        syncFilterControls();
        renderCompanies();
    });
}

if (verifiedOnlyToggle) {
    verifiedOnlyToggle.addEventListener("change", () => {
        verifiedOnly = verifiedOnlyToggle.checked;
        syncFilterControls();
        renderCompanies();
    });
}

if (resetFiltersBtn) {
    resetFiltersBtn.addEventListener("click", () => {
        activeSearch = "";
        activeCategory = "all";
        verifiedOnly = false;
        if (searchInput) searchInput.value = "";
        if (dashboardSearch) dashboardSearch.value = "";
        if (categoryFilter) categoryFilter.value = "all";
        if (verifiedOnlyToggle) verifiedOnlyToggle.checked = false;
        syncFilterControls();
        renderCompanies();
    });
}

// =====================================================
// HELPERS
// =====================================================

function getInitials(name) {
    const words = String(name || "C").trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        return (words[0][0] + words[1][0]).toUpperCase();
    }
    return String(words[0] || "C").slice(0, 2).toUpperCase();
}

function escapeHTML(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
