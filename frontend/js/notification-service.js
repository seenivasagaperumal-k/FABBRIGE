// =====================================================
// FABBRIDGE - NOTIFICATION SERVICE
// Smart company matching notifications, unread counts,
// dashboard feed helpers, and read/unread management
// =====================================================

import { db } from "./firebase.js";
import {
    collection,
    query,
    where,
    getDocs,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
import {
    isApprovedActiveCompany,
    companyMatchesCategory
} from "./categories.js";

/**
 * Convert Firestore timestamp / ISO string / Date to ms for sorting.
 */
export function getNotificationTimeMs(ts) {
    if (!ts) return 0;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.toDate === "function") return ts.toDate().getTime();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    const parsed = new Date(ts).getTime();
    return isNaN(parsed) ? 0 : parsed;
}

/**
 * Format notification timestamp for display.
 */
export function formatNotificationDate(ts) {
    if (!ts) return "Just now";
    try {
        const ms = getNotificationTimeMs(ts);
        if (!ms) return "Just now";
        return new Date(ms).toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
            hour12: true
        });
    } catch {
        return "Just now";
    }
}

/**
 * Determine notification icon based on type.
 */
export function getNotificationIcon(type) {
    if (type === "matching_requirement") return "🎯";
    if (type === "new_quotation") return "📨";
    if (type === "quotation_accepted") return "✅";
    if (type === "quotation_rejected") return "❌";
    if (type === "manufacturing_update" || type === "manufacturing_progress") return "🏭";
    return "🔔";
}

/**
 * Build primary/secondary action metadata for a notification record.
 */
export function getNotificationActions(notif) {
    const type = notif?.type || "";
    const reqId = notif?.requirementId || "";

    if (type === "matching_requirement" && reqId) {
        return {
            primaryUrl: notif.actionUrl || `marketplace.html?requirementId=${encodeURIComponent(reqId)}`,
            primaryLabel: "View Requirement",
            secondaryUrl: notif.submitUrl || `submit_quotation.html?requirementId=${encodeURIComponent(reqId)}`,
            secondaryLabel: "Submit Quotation"
        };
    }

    if (type === "new_quotation") {
        return {
            primaryUrl: notif.actionUrl || "received-quotations.html",
            primaryLabel: notif.actionLabel || "Review Quotation",
            secondaryUrl: "",
            secondaryLabel: ""
        };
    }

    if (
        type === "quotation_accepted" ||
        type === "manufacturing_update" ||
        type === "manufacturing_progress"
    ) {
        return {
            primaryUrl: notif.actionUrl || "tracking.html",
            primaryLabel: notif.actionLabel || "Track Order",
            secondaryUrl: "",
            secondaryLabel: ""
        };
    }

    if (type === "quotation_rejected") {
        return {
            primaryUrl: notif.actionUrl || "submitted-quotations.html",
            primaryLabel: notif.actionLabel || "View Quotations",
            secondaryUrl: "",
            secondaryLabel: ""
        };
    }

    if (notif?.actionUrl) {
        return {
            primaryUrl: notif.actionUrl,
            primaryLabel: notif.actionLabel || "Open",
            secondaryUrl: "",
            secondaryLabel: ""
        };
    }

    return {
        primaryUrl: "",
        primaryLabel: "",
        secondaryUrl: "",
        secondaryLabel: ""
    };
}

/**
 * Automatically identify approved, active companies whose registered specializations
 * match the posted requirement category and create deduplicated notifications.
 *
 * Never notifies:
 * - Unapproved, pending, rejected, suspended, or inactive companies
 * - Companies without registered specializations (never guesses category)
 * - Companies whose specializations do not match the requirement category
 * - The customer who posted the requirement
 */
export async function notifyMatchingCompaniesForRequirement({
    requirementId,
    requirementData,
    posterUserId
}) {
    const summary = {
        matchedCount: 0,
        createdCount: 0,
        skippedCount: 0
    };

    if (!requirementId || !requirementData || !requirementData.category) {
        return summary;
    }

    const reqCategory = String(requirementData.category || "").trim();
    const reqTitle = String(requirementData.title || requirementData.requirementTitle || "New Requirement").trim();

    try {
        const usersSnapshot = await getDocs(collection(db, "users"));
        const matchingCompanies = [];

        usersSnapshot.forEach((userDoc) => {
            if (posterUserId && userDoc.id === posterUserId) {
                return;
            }
            const userData = userDoc.data();
            if (!isApprovedActiveCompany(userData)) {
                return;
            }
            if (!companyMatchesCategory(userData, reqCategory)) {
                return;
            }
            matchingCompanies.push({
                id: userDoc.id,
                data: userData
            });
        });

        summary.matchedCount = matchingCompanies.length;
        if (matchingCompanies.length === 0) {
            return summary;
        }

        await Promise.all(
            matchingCompanies.map(async (company) => {
                const deterministicId = `req_match_${requirementId}_${company.id}`;
                const notifRef = doc(db, "notifications", deterministicId);

                try {
                    const existing = await getDoc(notifRef);
                    if (existing.exists()) {
                        summary.skippedCount++;
                        return;
                    }

                    await setDoc(notifRef, {
                        userId: company.id,
                        type: "matching_requirement",
                        title: "New Matching Requirement",
                        message: `A new ${reqTitle} requirement has been posted.`,
                        requirementId: requirementId,
                        requirementTitle: reqTitle,
                        requirementCategory: reqCategory,
                        requirementSubcategory: requirementData.subcategory || "",
                        customerId: posterUserId || "",
                        dedupeKey: `${requirementId}_${company.id}`,
                        actionUrl: `marketplace.html?requirementId=${encodeURIComponent(requirementId)}`,
                        submitUrl: `submit_quotation.html?requirementId=${encodeURIComponent(requirementId)}`,
                        actionLabel: "View Requirement / Submit Quotation",
                        read: false,
                        createdAt: serverTimestamp()
                    });
                    summary.createdCount++;
                } catch (err) {
                    console.error(`Failed to notify company ${company.id}:`, err);
                }
            })
        );
    } catch (error) {
        console.error("Error matching companies for requirement notification:", error);
    }

    return summary;
}

/**
 * Fetch notifications for a single user sorted newest-first, plus unread count.
 */
export async function fetchUserNotifications(userId, limitCount = 0) {
    if (!userId) {
        return { notifications: [], unreadCount: 0 };
    }

    const snapshot = await getDocs(
        query(collection(db, "notifications"), where("userId", "==", userId))
    );

    const all = [];
    let unreadCount = 0;

    snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const isRead = data.read === true;
        if (!isRead) {
            unreadCount++;
        }
        all.push({
            id: docSnap.id,
            ...data,
            read: isRead
        });
    });

    all.sort((a, b) => getNotificationTimeMs(b.createdAt) - getNotificationTimeMs(a.createdAt));

    const notifications = limitCount > 0 ? all.slice(0, limitCount) : all;
    return { notifications, unreadCount };
}

/**
 * Mark a single notification as read.
 */
export async function markNotificationAsRead(notificationId) {
    if (!notificationId) return;
    await updateDoc(doc(db, "notifications", notificationId), {
        read: true,
        readAt: serverTimestamp()
    });
}

/**
 * Mark all unread notifications for a user as read.
 */
export async function markAllNotificationsAsRead(userId) {
    if (!userId) return 0;
    const snapshot = await getDocs(
        query(collection(db, "notifications"), where("userId", "==", userId))
    );

    const updates = [];
    snapshot.forEach((docSnap) => {
        if (docSnap.data().read !== true) {
            updates.push(
                updateDoc(doc(db, "notifications", docSnap.id), {
                    read: true,
                    readAt: serverTimestamp()
                })
            );
        }
    });

    await Promise.all(updates);
    return updates.length;
}

/**
 * Mark a notification as read before navigating from an action link so the
 * Firestore update is not aborted by page unload on same-tab navigation.
 */
export async function navigateAndMarkNotificationRead(event, anchorEl, notificationId) {
    if (!anchorEl) return;

    const isModifiedClick =
        !event ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0 ||
        anchorEl.target === "_blank";

    if (isModifiedClick) {
        if (notificationId) {
            markNotificationAsRead(notificationId).catch((err) =>
                console.error("Auto mark read error:", err)
            );
        }
        return;
    }

    const href = anchorEl.getAttribute("href");
    if (!href) return;

    if (notificationId) {
        event.preventDefault();
        await Promise.race([
            markNotificationAsRead(notificationId).catch((err) =>
                console.error("Auto mark read error:", err)
            ),
            new Promise((resolve) => setTimeout(resolve, 600))
        ]);
        window.location.href = href;
    }
}
