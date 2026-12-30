// ======================================================
// FABBRIDGE - CUSTOMER DASHBOARD
// ======================================================

import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

import {
    collection,
    getDocs,
    doc,
    getDoc,
    query,
    where
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

import {
    acceptQuotation,
    rejectQuotation,
    fetchCustomerQuotations,
    formatQuotationDate,
    normalizeQuotationStatus
} from "./quotation-service.js";

import {
    fetchUserNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    getNotificationIcon,
    formatNotificationDate,
    getNotificationActions,
    navigateAndMarkNotificationRead
} from "./notification-service.js";

import { openCustomerTrackingModal } from "./manufacturing-tracking.js";
import { isSafeImageDataUrl, openImageLightbox } from "./image-base64.js";
import {
    extractSpecializations,
    getCategoryIcon,
    isCompanyAccount,
    isApprovedActiveCompany
} from "./categories.js";


// ======================================================
// HTML ELEMENTS
// ======================================================

const userNameElement =
    document.getElementById("userName");

const welcomeNameElement =
    document.getElementById("welcomeName");

const totalRequirementsElement =
    document.getElementById("totalRequirements");

const receivedQuotationsElement =
    document.getElementById("receivedQuotations");

const acceptedQuotationsElement =
    document.getElementById("acceptedQuotations");

const pendingQuotationsElement =
    document.getElementById("pendingQuotations");

const notificationCountElement =
    document.getElementById("notificationCount");

const recentActivityElement =
    document.getElementById("recentActivity");

const dashboardQuotationsList =
    document.getElementById("dashboardQuotationsList");

const quoteFilterTabs =
    document.getElementById("quoteFilterTabs");

const dashboardNotificationsList =
    document.getElementById("dashboardNotificationsList");

const dashboardUnreadBadge =
    document.getElementById("dashboardUnreadBadge");

const dashboardMarkAllReadBtn =
    document.getElementById("dashboardMarkAllReadBtn");

const logoutBtn =
    document.getElementById("logoutBtn");

const dashboardSearch =
    document.getElementById("dashboardSearch");

const companySearchInput =
    document.getElementById("companySearchInput");

const clearCustomerCompanySearch =
    document.getElementById("clearCustomerCompanySearch");

const companyList =
    document.getElementById("companyList");

const companyModalOverlay =
    document.getElementById("dashboardCompanyModal");
const closeCompanyModalBtn =
    document.getElementById("closeCompanyModalBtn");
const dcmFooterCloseBtn =
    document.getElementById("dcmFooterCloseBtn");
const dcmAvatar =
    document.getElementById("dcmAvatar");
const dcmCompanyName =
    document.getElementById("dcmCompanyName");
const dcmVerifiedBadge =
    document.getElementById("dcmVerifiedBadge");
const dcmOwner =
    document.getElementById("dcmOwner");
const dcmSpecs =
    document.getElementById("dcmSpecs");
const dcmHeaderActions =
    document.getElementById("dcmHeaderActions");
const dcmPhone =
    document.getElementById("dcmPhone");
const dcmEmail =
    document.getElementById("dcmEmail");
const dcmLocation =
    document.getElementById("dcmLocation");
const dcmCompanyType =
    document.getElementById("dcmCompanyType");
const dcmAbout =
    document.getElementById("dcmAbout");
const dcmProducts =
    document.getElementById("dcmProducts");
const dcmServices =
    document.getElementById("dcmServices");
const dcmFullProfileLink =
    document.getElementById("dcmFullProfileLink");


// ======================================================
// STATE
// ======================================================

let currentUser = null;
let allCustomerQuotations = [];
let activeQuotationFilter = "all";
let searchQueryText = "";
let acceptedRequirementIds = new Set();
let cachedCompanies = null;
let companiesLoadPromise = null;
const companyOfferingsCache = new Map();
let activeCompanyModalId = null;


// ======================================================
// AUTH
// ======================================================

onAuthStateChanged(auth, async (user) => {

    if (!user) {

        window.location.replace("login.html");

        return;
    }

    currentUser = user;

    try {

        await loadUserProfile(user.uid);

        await refreshDashboard(user.uid);

    }

    catch (error) {

        console.error(
            "Customer dashboard error:",
            error
        );

    }

});

async function refreshDashboard(userId) {
    await Promise.all([
        loadDashboardData(userId),
        loadDashboardNotifications(userId),
        loadRecentActivity(userId)
    ]);
}


// ======================================================
// LOAD USER PROFILE
// ======================================================

async function loadUserProfile(userId) {

    try {

        const userRef =
            doc(
                db,
                "users",
                userId
            );

        const snapshot =
            await getDoc(userRef);

        if (!snapshot.exists()) {

            console.warn(
                "Customer profile not found."
            );

            return;
        }

        const data =
            snapshot.data();

        const name =
            data.ownerName ||
            data.name ||
            data.fullName ||
            "Customer";

        if (userNameElement) {

            userNameElement.textContent =
                name;

        }

        if (welcomeNameElement) {

            welcomeNameElement.textContent =
                name;

        }

    }

    catch (error) {

        console.error(
            "Profile loading error:",
            error
        );

    }

}


// ======================================================
// LOAD DASHBOARD DATA (METRICS + QUOTATIONS)
// ======================================================

async function loadDashboardData(userId) {

    try {

        const requirementsSnapshot =
            await getDocs(
                query(
                    collection(
                        db,
                        "requirements"
                    ),
                    where(
                        "userId",
                        "==",
                        userId
                    )
                )
            );

        if (totalRequirementsElement) {

            totalRequirementsElement.textContent =
                requirementsSnapshot.size;

        }

        const quotations = await fetchCustomerQuotations(userId);
        allCustomerQuotations = quotations;

        acceptedRequirementIds = new Set();
        let accepted = 0;
        let pending = 0;

        quotations.forEach((data) => {
            const status = normalizeQuotationStatus(data.status);

            if (status === "accepted") {
                accepted++;
                if (data.requirementId) {
                    acceptedRequirementIds.add(data.requirementId);
                }
            } else if (status === "waiting") {
                pending++;
            }
        });

        // Also check requirement docs in case acceptedQuotationId is set
        requirementsSnapshot.forEach((reqDoc) => {
            const rData = reqDoc.data();
            if (
                rData.acceptedQuotationId ||
                String(rData.status || "").trim().toLowerCase() === "accepted"
            ) {
                acceptedRequirementIds.add(reqDoc.id);
            }
        });

        if (receivedQuotationsElement) {
            receivedQuotationsElement.textContent = quotations.length;
        }

        if (acceptedQuotationsElement) {
            acceptedQuotationsElement.textContent = accepted;
        }

        if (pendingQuotationsElement) {
            pendingQuotationsElement.textContent = pending;
        }

        renderDashboardQuotations();

    }

    catch (error) {

        console.error(
            "Dashboard data error:",
            error
        );

        if (dashboardQuotationsList) {
            dashboardQuotationsList.innerHTML = `
                <div class="dashboard-empty-state">
                    Unable to load received quotations right now.
                </div>
            `;
        }

    }

}


// ======================================================
// RENDER RECEIVED QUOTATIONS ON DASHBOARD
// ======================================================

function renderDashboardQuotations() {
    if (!dashboardQuotationsList) return;

    const filtered = allCustomerQuotations.filter((item) => {
        const status = normalizeQuotationStatus(item.status);
        if (activeQuotationFilter !== "all" && status !== activeQuotationFilter) {
            return false;
        }

        if (searchQueryText) {
            const company = String(item.manufacturerName || item.companyName || "").toLowerCase();
            const title = String(item.requirementTitle || "").toLowerCase();
            const statusLabel = status.toLowerCase();
            if (
                !company.includes(searchQueryText) &&
                !title.includes(searchQueryText) &&
                !statusLabel.includes(searchQueryText)
            ) {
                return false;
            }
        }

        return true;
    });

    if (filtered.length === 0) {
        const emptyText = allCustomerQuotations.length === 0
            ? "No quotations received yet. Post a requirement or wait for companies to quote."
            : "No quotations match the selected filter or search.";
        dashboardQuotationsList.innerHTML = `
            <div class="dashboard-empty-state">${escapeHTML(emptyText)}</div>
        `;
        return;
    }

    dashboardQuotationsList.innerHTML = "";

    filtered.forEach((quote) => {
        const status = normalizeQuotationStatus(quote.status);
        const companyName = quote.manufacturerName || quote.companyName || "Unknown Company";
        const requirementTitle = quote.requirementTitle || "Untitled Requirement";
        const amount = quote.price !== undefined && quote.price !== null && quote.price !== ""
            ? `₹${Number(quote.price).toLocaleString("en-IN")}`
            : "Not specified";
        const deliveryTime = quote.delivery || quote.deliveryTime || "Not specified";
        const submittedDate = formatQuotationDate(quote.createdAt);
        const statusLabel =
            status === "accepted" ? "Accepted" : status === "rejected" ? "Rejected" : "Pending";
        const requirementLocked =
            Boolean(quote.requirementId && acceptedRequirementIds.has(quote.requirementId)) &&
            status !== "accepted";

        const card = document.createElement("div");
        card.className = "quotation-card";

        let actionsHtml = "";
        if (status === "waiting") {
            actionsHtml = `
                <button
                    type="button"
                    class="q-btn q-btn-accept"
                    data-action="accept"
                    data-id="${escapeHTML(quote.id)}"
                    ${requirementLocked ? "disabled title=\"Another quotation has already been accepted for this requirement.\"" : ""}
                >
                    ✓ Accept
                </button>
                <button
                    type="button"
                    class="q-btn q-btn-reject"
                    data-action="reject"
                    data-id="${escapeHTML(quote.id)}"
                >
                    ✕ Reject
                </button>
            `;
        } else if (status === "accepted") {
            actionsHtml = `
                <button
                    type="button"
                    class="q-btn q-btn-track"
                    data-action="track"
                    data-id="${escapeHTML(quote.id)}"
                >
                    🏭 Track Order
                </button>
            `;
        }

        if (quote.manufacturerId) {
            actionsHtml += `
                <a
                    href="company-profile.html?userId=${encodeURIComponent(quote.manufacturerId)}"
                    class="q-btn q-btn-view"
                >
                    🏢 View Company
                </a>
            `;
        }

        card.innerHTML = `
            <div class="quotation-card-header">
                <div>
                    <h3 class="quotation-company">${escapeHTML(companyName)}</h3>
                    <p class="quotation-req-title">📋 ${escapeHTML(requirementTitle)}</p>
                </div>
                <span class="quote-status-badge ${status}">${escapeHTML(statusLabel)}</span>
            </div>

            <div class="quotation-meta-grid">
                <div class="quotation-meta-item">
                    <span class="quotation-meta-label">Quotation Amount</span>
                    <span class="quotation-meta-value amount">${escapeHTML(amount)}</span>
                </div>
                <div class="quotation-meta-item">
                    <span class="quotation-meta-label">Est. Delivery Time</span>
                    <span class="quotation-meta-value">🚚 ${escapeHTML(deliveryTime)}</span>
                </div>
                <div class="quotation-meta-item">
                    <span class="quotation-meta-label">Submitted Date</span>
                    <span class="quotation-meta-value">📅 ${escapeHTML(submittedDate)}</span>
                </div>
                <div class="quotation-meta-item">
                    <span class="quotation-meta-label">Status</span>
                    <span class="quotation-meta-value">${escapeHTML(statusLabel)}</span>
                </div>
            </div>

            ${status === "accepted" ? `
                <div class="quotation-stage-chip">
                    🏭 Tracking Stage: <strong>${escapeHTML(quote.manufacturingStage || "Order Confirmed")}</strong>
                </div>
            ` : ""}

            ${requirementLocked ? `
                <div class="quotation-note-lock">
                    🔒 Another quotation has already been accepted for this requirement.
                </div>
            ` : ""}

            <div class="quotation-card-actions">
                ${actionsHtml}
            </div>
        `;

        dashboardQuotationsList.appendChild(card);
    });
}


// Filter tabs click handler
if (quoteFilterTabs) {
    quoteFilterTabs.addEventListener("click", (event) => {
        const btn = event.target.closest(".filter-tab");
        if (!btn) return;
        activeQuotationFilter = btn.dataset.filter || "all";
        quoteFilterTabs.querySelectorAll(".filter-tab").forEach((t) => {
            t.classList.toggle("active", t === btn);
        });
        renderDashboardQuotations();
    });
}

// Quotation card actions (Accept / Reject / Track)
if (dashboardQuotationsList) {
    dashboardQuotationsList.addEventListener("click", async (event) => {
        const btn = event.target.closest("[data-action]");
        if (!btn) return;

        const action = btn.dataset.action;
        const quotationId = btn.dataset.id;
        if (!quotationId) return;

        if (action === "track") {
            openCustomerTrackingModal(quotationId);
            return;
        }

        if (action !== "accept" && action !== "reject") return;

        const verb = action === "accept" ? "accept" : "reject";
        const confirmed = confirm(
            action === "accept"
                ? "Accept this quotation? This will confirm the order and start manufacturing tracking."
                : "Are you sure you want to reject this quotation?"
        );
        if (!confirmed) return;

        const card = btn.closest(".quotation-card");
        const buttons = card ? card.querySelectorAll("button") : [btn];
        buttons.forEach((b) => {
            b.disabled = true;
        });

        try {
            if (action === "accept") {
                await acceptQuotation(quotationId, currentUser);
                alert("Quotation accepted! Manufacturing tracking has been initiated.");
            } else {
                await rejectQuotation(quotationId, currentUser);
                alert("Quotation rejected and company notified.");
            }

            if (currentUser) {
                await refreshDashboard(currentUser.uid);
            }
        } catch (error) {
            console.error(`Quotation ${verb} error:`, error);
            alert(error.message || `Unable to ${verb} quotation.`);
            buttons.forEach((b) => {
                b.disabled = false;
            });
        }
    });
}


// ======================================================
// NOTIFICATIONS ON CUSTOMER DASHBOARD
// ======================================================

async function loadDashboardNotifications(userId) {

    try {

        const { notifications, unreadCount } = await fetchUserNotifications(userId, 5);

        if (notificationCountElement) {
            notificationCountElement.textContent = unreadCount;
        }

        if (dashboardUnreadBadge) {
            if (unreadCount > 0) {
                dashboardUnreadBadge.textContent = `${unreadCount} unread`;
                dashboardUnreadBadge.style.display = "inline-flex";
            } else {
                dashboardUnreadBadge.style.display = "none";
            }
        }

        if (dashboardMarkAllReadBtn) {
            dashboardMarkAllReadBtn.style.display = unreadCount > 0 ? "inline-flex" : "none";
        }

        renderDashboardNotifications(notifications);

    }

    catch (error) {

        console.error(
            "Notification error:",
            error
        );

        if (dashboardNotificationsList) {
            dashboardNotificationsList.innerHTML = `
                <div class="dashboard-empty-state">
                    Unable to load notifications.
                </div>
            `;
        }

    }

}

function renderDashboardNotifications(notifications) {
    if (!dashboardNotificationsList) return;

    if (!notifications || notifications.length === 0) {
        dashboardNotificationsList.innerHTML = `
            <div class="dashboard-empty-state">
                No notifications yet. You will be notified when companies submit quotations or update manufacturing stages.
            </div>
        `;
        return;
    }

    dashboardNotificationsList.innerHTML = "";

    notifications.forEach((notif) => {
        const isRead = notif.read === true;
        const icon = getNotificationIcon(notif.type);
        const dateText = formatNotificationDate(notif.createdAt);
        const actions = getNotificationActions(notif);

        const item = document.createElement("div");
        item.className = `dash-notif-item ${isRead ? "" : "unread"}`;

        item.innerHTML = `
            <div class="dash-notif-icon">${icon}</div>
            <div class="dash-notif-body">
                <div class="dash-notif-top">
                    <h4 class="dash-notif-title">${escapeHTML(notif.title || "Notification")}</h4>
                    <span class="dash-notif-time">${escapeHTML(dateText)}</span>
                </div>
                <p class="dash-notif-msg">${escapeHTML(notif.message || "You have a new update.")}</p>
                <div class="dash-notif-actions">
                    ${actions.primaryUrl ? `
                        <a
                            href="${escapeHTML(actions.primaryUrl)}"
                            class="notif-action-btn primary"
                            data-notif-open="${escapeHTML(notif.id)}"
                        >
                            ${escapeHTML(actions.primaryLabel)}
                        </a>
                    ` : ""}
                    ${!isRead ? `
                        <button
                            type="button"
                            class="notif-action-btn secondary"
                            data-notif-read="${escapeHTML(notif.id)}"
                        >
                            ✓ Mark as Read
                        </button>
                    ` : `
                        <span class="notif-read-tag">✓ Read</span>
                    `}
                </div>
            </div>
        `;

        dashboardNotificationsList.appendChild(item);
    });
}

if (dashboardNotificationsList) {
    dashboardNotificationsList.addEventListener("click", async (event) => {
        const readBtn = event.target.closest("[data-notif-read]");
        if (readBtn) {
            const notifId = readBtn.dataset.notifRead;
            try {
                await markNotificationAsRead(notifId);
                if (currentUser) await loadDashboardNotifications(currentUser.uid);
            } catch (err) {
                console.error("Failed to mark notification read:", err);
            }
            return;
        }

        const openLink = event.target.closest("[data-notif-open]");
        if (openLink) {
            const notifId = openLink.dataset.notifOpen;
            await navigateAndMarkNotificationRead(event, openLink, notifId);
        }
    });
}

if (dashboardMarkAllReadBtn) {
    dashboardMarkAllReadBtn.addEventListener("click", async () => {
        if (!currentUser) return;
        try {
            await markAllNotificationsAsRead(currentUser.uid);
            await loadDashboardNotifications(currentUser.uid);
        } catch (err) {
            console.error("Mark all read error:", err);
        }
    });
}


// ======================================================
// RECENT ACTIVITY
// ======================================================

async function loadRecentActivity(userId) {

    if (!recentActivityElement) {

        return;

    }


    try {

        const activities = [];

        const requirementsSnapshot =
            await getDocs(
                query(
                    collection(
                        db,
                        "requirements"
                    ),
                    where(
                        "userId",
                        "==",
                        userId
                    )
                )
            );


        requirementsSnapshot.forEach(
            (requirementDoc) => {

                const data =
                    requirementDoc.data();

                activities.push({

                    text:
                        `Requirement "${
                            data.title ||
                            data.requirementTitle ||
                            "Untitled"
                        }" posted`

                });

            }
        );

        const quotationsSnapshot =
            await getDocs(
                query(
                    collection(
                        db,
                        "quotations"
                    ),
                    where(
                        "customerId",
                        "==",
                        userId
                    )
                )
            );


        quotationsSnapshot.forEach(
            (quotationDoc) => {

                const data =
                    quotationDoc.data();

                activities.push({

                    text:
                        `Quotation received from ${
                            data.manufacturerName ||
                            data.companyName ||
                            "Company"
                        } - ${
                            data.status ||
                            "Waiting"
                        }`

                });

            }
        );

        recentActivityElement.innerHTML = "";

        if (
            activities.length === 0
        ) {

            recentActivityElement.innerHTML = `
                <li>
                    No recent activity.
                </li>
            `;

            return;

        }

        activities
            .slice(-5)
            .reverse()
            .forEach(
                (activity) => {

                    const li =
                        document.createElement(
                            "li"
                        );

                    li.textContent =
                        activity.text;

                    recentActivityElement
                        .appendChild(li);

                }
            );

    }

    catch (error) {

        console.error(
            "Recent activity error:",
            error
        );

        recentActivityElement.innerHTML = `
            <li>
                Unable to load recent activity.
            </li>
        `;

    }

}


// ======================================================
// FIND COMPANIES SEARCH (CUSTOMER DASHBOARD)
// ======================================================

const EXCLUDED_COMPANY_STATUSES = new Set(["rejected", "suspended", "inactive", "disabled"]);

async function ensureCompaniesLoaded() {
    if (cachedCompanies) return cachedCompanies;
    if (companiesLoadPromise) return companiesLoadPromise;

    companiesLoadPromise = (async () => {
        const snapshot = await getDocs(collection(db, "users"));
        const list = [];

        snapshot.forEach((userDoc) => {
            const data = userDoc.data() || {};
            if (!isCompanyAccount(data)) return;

            const status = String(data.status || "").trim().toLowerCase();
            if (
                EXCLUDED_COMPANY_STATUSES.has(status) ||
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

            list.push({
                id: userDoc.id,
                companyName,
                ownerName: (data.ownerName || data.name || data.fullName || data.username || "").trim(),
                email: (data.email || "").trim(),
                phone: (data.phone || data.phoneNumber || "").trim(),
                location: (data.address || data.fullAddress || data.companyAddress || data.location || data.city || "").trim(),
                about: (data.about || "").trim(),
                specializations: extractSpecializations(data),
                companyType: (data.companyType || data.type || "").trim(),
                verified: isApprovedActiveCompany(data)
            });
        });

        list.sort((a, b) => {
            if (a.verified !== b.verified) return a.verified ? -1 : 1;
            return a.companyName.localeCompare(b.companyName);
        });

        cachedCompanies = list;
        return list;
    })();

    try {
        return await companiesLoadPromise;
    } catch (err) {
        companiesLoadPromise = null;
        throw err;
    }
}

async function renderCompanySearchResults(rawQuery) {
    if (!companyList) return;
    const text = String(rawQuery || "").trim().toLowerCase();

    if (clearCustomerCompanySearch) {
        clearCustomerCompanySearch.style.display = text ? "flex" : "none";
    }

    if (!text) {
        companyList.innerHTML = `
            <div class="dashboard-empty-state">
                Type a company name, specialization, or location to search and view company details.
            </div>
        `;
        return;
    }

    if (!cachedCompanies) {
        companyList.innerHTML = `
            <div class="dashboard-empty-state">Searching companies...</div>
        `;
    }

    try {
        const companies = await ensureCompaniesLoaded();
        const matches = companies.filter((c) => {
            const haystack = [
                c.companyName,
                c.ownerName,
                c.email,
                c.phone,
                c.location,
                c.about,
                c.companyType,
                ...c.specializations
            ]
                .join(" ")
                .toLowerCase();
            return haystack.includes(text);
        });

        // Prioritize exact and prefix company name matches
        matches.sort((a, b) => {
            const aName = a.companyName.toLowerCase();
            const bName = b.companyName.toLowerCase();
            const aExact = aName === text ? 0 : aName.startsWith(text) ? 1 : aName.includes(text) ? 2 : 3;
            const bExact = bName === text ? 0 : bName.startsWith(text) ? 1 : bName.includes(text) ? 2 : 3;
            if (aExact !== bExact) return aExact - bExact;
            if (a.verified !== b.verified) return a.verified ? -1 : 1;
            return a.companyName.localeCompare(b.companyName);
        });

        if (matches.length === 0) {
            companyList.innerHTML = `
                <div class="dashboard-empty-state">
                    No companies found matching "${escapeHTML(rawQuery.trim())}".
                </div>
            `;
            return;
        }

        const shown = matches.slice(0, 6);
        companyList.innerHTML = "";

        shown.forEach((company) => {
            const card = document.createElement("div");
            card.className = "cust-company-card";

            const initials = getCompanyInitials(company.companyName);
            const badgeHtml = company.verified
                ? `<span class="cust-verified-pill">✓ Verified</span>`
                : `<span class="cust-unverified-pill">Unverified</span>`;

            const specsHtml = company.specializations.slice(0, 3)
                .map((s) => `<span class="cust-spec-pill">${getCategoryIcon(s)} ${escapeHTML(s)}</span>`)
                .join("");

            const extraSpecs = company.specializations.length > 3
                ? `<span class="cust-spec-pill muted">+${company.specializations.length - 3} more</span>`
                : "";

            const aboutHtml = company.about
                ? `<p class="cust-company-about">${escapeHTML(company.about)}</p>`
                : "";

            card.innerHTML = `
                <div class="cust-company-card-main">
                    <div class="cust-company-icon">${escapeHTML(initials)}</div>
                    <div class="cust-company-info">
                        <div class="cust-company-title-row">
                            <h3>${escapeHTML(company.companyName)}</h3>
                            ${badgeHtml}
                        </div>
                        ${company.ownerName ? `<p class="cust-company-meta">👤 ${escapeHTML(company.ownerName)}</p>` : ""}
                    </div>
                </div>

                ${(specsHtml || extraSpecs) ? `<div class="cust-company-specs">${specsHtml}${extraSpecs}</div>` : ""}
                ${aboutHtml}

                <div class="cust-company-details-list">
                    <div class="cust-detail-row" title="${escapeHTML(company.location || "Location not provided")}">
                        <span>📍</span>
                        <span>${escapeHTML(company.location || "Location not provided")}</span>
                    </div>
                    ${company.phone ? `
                        <div class="cust-detail-row">
                            <span>📞</span>
                            <span>${escapeHTML(company.phone)}</span>
                        </div>
                    ` : ""}
                    ${company.email ? `
                        <div class="cust-detail-row" title="${escapeHTML(company.email)}">
                            <span>📧</span>
                            <span>${escapeHTML(company.email)}</span>
                        </div>
                    ` : ""}
                </div>

                <div class="cust-company-actions">
                    <button
                        type="button"
                        class="q-btn q-btn-track cust-view-details-btn"
                        data-company-id="${escapeHTML(company.id)}"
                    >
                        👁️ View Details
                    </button>
                    <a
                        href="company-profile.html?userId=${encodeURIComponent(company.id)}"
                        class="q-btn q-btn-view cust-full-profile-btn"
                        title="Open full company profile page"
                    >
                        Full Page &rarr;
                    </a>
                </div>
            `;

            companyList.appendChild(card);
        });

        if (matches.length > shown.length) {
            const more = document.createElement("div");
            more.className = "cust-more-results";
            more.innerHTML = `
                <a href="companies.html?q=${encodeURIComponent(rawQuery.trim())}" class="view-all-link">
                    View all ${matches.length} matching companies &rarr;
                </a>
            `;
            companyList.appendChild(more);
        }
    } catch (error) {
        console.error("Company search error:", error);
        companyList.innerHTML = `
            <div class="dashboard-empty-state">Unable to search companies right now.</div>
        `;
    }
}

function getCompanyInitials(name) {
    const words = String(name || "C").trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        return (words[0][0] + words[1][0]).toUpperCase();
    }
    return String(words[0] || "C").slice(0, 2).toUpperCase();
}

async function openDashboardCompanyModal(companyId) {
    if (!companyModalOverlay || !companyId) return;

    const companies = await ensureCompaniesLoaded();
    const company = companies.find((c) => c.id === companyId);
    if (!company) return;

    activeCompanyModalId = companyId;

    if (dcmAvatar) dcmAvatar.textContent = getCompanyInitials(company.companyName);
    if (dcmCompanyName) dcmCompanyName.textContent = company.companyName;
    if (dcmVerifiedBadge) {
        dcmVerifiedBadge.textContent = company.verified ? "✓ Verified Company" : "Unverified";
        dcmVerifiedBadge.className = company.verified ? "cust-verified-pill" : "cust-unverified-pill";
    }
    if (dcmOwner) {
        dcmOwner.textContent = company.ownerName ? `👤 Owner: ${company.ownerName}` : "";
        dcmOwner.style.display = company.ownerName ? "block" : "none";
    }
    if (dcmSpecs) {
        if (company.specializations.length > 0) {
            dcmSpecs.innerHTML = company.specializations
                .map((s) => `<span class="cust-spec-pill">${getCategoryIcon(s)} ${escapeHTML(s)}</span>`)
                .join("");
            dcmSpecs.style.display = "flex";
        } else {
            dcmSpecs.innerHTML = "";
            dcmSpecs.style.display = "none";
        }
    }

    if (dcmHeaderActions) {
        let actions = "";
        if (company.phone) {
            actions += `<a href="tel:${escapeHTML(company.phone.replace(/\s+/g, ""))}" class="dcm-contact-btn primary">📞 Call</a>`;
        }
        if (company.email) {
            actions += `<a href="mailto:${escapeHTML(company.email)}?subject=${encodeURIComponent(`Business Inquiry - ${company.companyName}`)}" class="dcm-contact-btn secondary">✉️ Email</a>`;
        }
        dcmHeaderActions.innerHTML = actions;
        dcmHeaderActions.style.display = actions ? "flex" : "none";
    }

    if (dcmPhone) dcmPhone.textContent = company.phone || "Not provided";
    if (dcmEmail) dcmEmail.textContent = company.email || "Not provided";
    if (dcmLocation) dcmLocation.textContent = company.location || "Location not provided";
    if (dcmCompanyType) {
        dcmCompanyType.textContent = company.specializations.length > 0
            ? company.specializations.join(", ")
            : (company.companyType || "Manufacturing");
    }
    if (dcmAbout) {
        dcmAbout.textContent = company.about || "About information not added yet.";
    }
    if (dcmFullProfileLink) {
        dcmFullProfileLink.href = `company-profile.html?userId=${encodeURIComponent(company.id)}`;
    }

    if (dcmProducts) dcmProducts.innerHTML = `<p class="dcm-empty">Loading products...</p>`;
    if (dcmServices) dcmServices.innerHTML = `<p class="dcm-empty">Loading services...</p>`;

    companyModalOverlay.style.display = "flex";
    document.body.style.overflow = "hidden";

    // Fetch products & services (cached per company)
    try {
        let offerings = companyOfferingsCache.get(companyId);
        if (!offerings) {
            const [prodSnap, servSnap] = await Promise.all([
                getDocs(query(collection(db, "products"), where("userId", "==", companyId))),
                getDocs(query(collection(db, "services"), where("userId", "==", companyId)))
            ]);
            const products = [];
            prodSnap.forEach((d) => products.push(d.data() || {}));
            const services = [];
            servSnap.forEach((d) => services.push(d.data() || {}));
            offerings = { products, services };
            companyOfferingsCache.set(companyId, offerings);
        }

        // Bail out if user switched/closed modal while loading
        if (activeCompanyModalId !== companyId) return;

        renderModalProducts(offerings.products);
        renderModalServices(offerings.services);
    } catch (error) {
        console.error("Failed to load company offerings:", error);
        if (activeCompanyModalId !== companyId) return;
        if (dcmProducts) dcmProducts.innerHTML = `<p class="dcm-empty">Unable to load products.</p>`;
        if (dcmServices) dcmServices.innerHTML = `<p class="dcm-empty">Unable to load services.</p>`;
    }
}

function renderModalProducts(products) {
    if (!dcmProducts) return;
    if (!products || products.length === 0) {
        dcmProducts.innerHTML = `<p class="dcm-empty">No products listed by this company yet.</p>`;
        return;
    }

    dcmProducts.innerHTML = "";
    products.forEach((product) => {
        const card = document.createElement("div");
        card.className = "dcm-item-card";
        const hasImg = isSafeImageDataUrl(product.productImage);

        card.innerHTML = `
            ${hasImg ? `
                <div class="dcm-item-img-wrap" title="Click to preview image">
                    <img src="${product.productImage}" alt="${escapeHTML(product.productName || "Product")}">
                </div>
            ` : ""}
            <h4>📦 ${escapeHTML(product.productName || "Product")}</h4>
            <p class="dcm-item-desc">${escapeHTML(product.description || "No description provided.")}</p>
            <div class="dcm-item-meta">
                <span><strong>Category:</strong> ${escapeHTML(product.category || "Other")}</span>
                <span><strong>Price:</strong> ₹${escapeHTML(product.price ?? "N/A")}</span>
                ${product.quantity !== undefined && product.quantity !== "" ? `<span><strong>Qty:</strong> ${escapeHTML(product.quantity)}</span>` : ""}
            </div>
        `;

        if (hasImg) {
            const imgWrap = card.querySelector(".dcm-item-img-wrap");
            if (imgWrap) {
                imgWrap.addEventListener("click", () => {
                    openImageLightbox(
                        product.productImage,
                        product.productImageName || product.productName || "Product Image"
                    );
                });
            }
        }

        dcmProducts.appendChild(card);
    });
}

function renderModalServices(services) {
    if (!dcmServices) return;
    if (!services || services.length === 0) {
        dcmServices.innerHTML = `<p class="dcm-empty">No services listed by this company yet.</p>`;
        return;
    }

    dcmServices.innerHTML = "";
    services.forEach((service) => {
        const card = document.createElement("div");
        card.className = "dcm-item-card";
        card.innerHTML = `
            <h4>🛠️ ${escapeHTML(service.serviceName || "Service")}</h4>
            <p class="dcm-item-desc">${escapeHTML(service.description || "No description provided.")}</p>
            <div class="dcm-item-meta">
                <span><strong>Category:</strong> ${escapeHTML(service.category || "Other")}</span>
                <span><strong>Price:</strong> ₹${escapeHTML(service.price ?? "N/A")}</span>
            </div>
        `;
        dcmServices.appendChild(card);
    });
}

function closeDashboardCompanyModal() {
    if (!companyModalOverlay) return;
    activeCompanyModalId = null;
    companyModalOverlay.style.display = "none";
    document.body.style.overflow = "";
}

if (companyList) {
    companyList.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-company-id]");
        if (!btn) return;
        const companyId = btn.dataset.companyId;
        if (companyId) {
            openDashboardCompanyModal(companyId);
        }
    });
}

if (closeCompanyModalBtn) {
    closeCompanyModalBtn.addEventListener("click", closeDashboardCompanyModal);
}

if (dcmFooterCloseBtn) {
    dcmFooterCloseBtn.addEventListener("click", closeDashboardCompanyModal);
}

if (companyModalOverlay) {
    companyModalOverlay.addEventListener("click", (event) => {
        if (event.target === companyModalOverlay) {
            closeDashboardCompanyModal();
        }
    });
}

document.addEventListener("keydown", (event) => {
    if (
        event.key === "Escape" &&
        companyModalOverlay &&
        companyModalOverlay.style.display !== "none" &&
        !document.getElementById("fbImageLightboxOverlay")
    ) {
        closeDashboardCompanyModal();
    }
});

if (companySearchInput) {
    companySearchInput.addEventListener("input", () => {
        renderCompanySearchResults(companySearchInput.value);
    });
}

if (clearCustomerCompanySearch) {
    clearCustomerCompanySearch.addEventListener("click", () => {
        const previousQuery = companySearchInput ? companySearchInput.value.trim().toLowerCase() : "";
        if (companySearchInput) {
            companySearchInput.value = "";
            companySearchInput.focus();
        }
        if (dashboardSearch && previousQuery && dashboardSearch.value.trim().toLowerCase() === previousQuery) {
            dashboardSearch.value = "";
            searchQueryText = "";
            renderDashboardQuotations();
        }
        renderCompanySearchResults("");
    });
}


// ======================================================
// DASHBOARD SEARCH
// ======================================================

if (dashboardSearch) {

    dashboardSearch.addEventListener(
        "input",
        () => {

            const rawVal = dashboardSearch.value;

            searchQueryText =
                rawVal
                    .trim()
                    .toLowerCase();

            renderDashboardQuotations();

            if (companySearchInput) {
                companySearchInput.value = rawVal;
            }
            renderCompanySearchResults(rawVal);

        }
    );

    dashboardSearch.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && dashboardSearch.value.trim()) {
            const section = document.getElementById("companySearchSection");
            if (section) {
                section.scrollIntoView({ behavior: "smooth", block: "start" });
            }
        }
    });

}


// ======================================================
// LOGOUT
// ======================================================

if (logoutBtn) {

    logoutBtn.addEventListener(
        "click",
        async (event) => {

            event.preventDefault();

            try {

                await signOut(auth);
                localStorage.clear();
                sessionStorage.clear();
                document.cookie.split(";").forEach((c) => {
                    document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/");
                });
                window.location.replace("login.html");

            }

            catch (error) {

                console.error(
                    "Logout error:",
                    error
                );

                alert(
                    "Unable to logout."
                );

            }

        }
    );

}

// ==================================================
// MOBILE SIDEBAR TOGGLE
// ==================================================
document.addEventListener("DOMContentLoaded", () => {
    const hamburger = document.getElementById("hamburgerMenu");
    const sidebar = document.querySelector(".sidebar");
    
    if (hamburger && sidebar) {
        hamburger.addEventListener("click", () => {
            sidebar.classList.toggle("open");
        });
        
        const links = sidebar.querySelectorAll("a");
        links.forEach(link => {
            link.addEventListener("click", () => {
                sidebar.classList.remove("open");
            });
        });
    }
});


// Prevent back button from showing protected page after logout
window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
        onAuthStateChanged(auth, (user) => {
            if (!user) window.location.replace("login.html");
        });
    }
});

// ======================================================
// SECURITY HELPER
// ======================================================

function escapeHTML(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
