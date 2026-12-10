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


// ======================================================
// STATE
// ======================================================

let currentUser = null;
let allCustomerQuotations = [];
let activeQuotationFilter = "all";
let searchQueryText = "";
let acceptedRequirementIds = new Set();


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
// DASHBOARD SEARCH
// ======================================================

if (dashboardSearch) {

    dashboardSearch.addEventListener(
        "input",
        () => {

            searchQueryText =
                dashboardSearch.value
                    .trim()
                    .toLowerCase();

            renderDashboardQuotations();

        }
    );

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
