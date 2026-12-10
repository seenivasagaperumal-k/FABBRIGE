// =====================================================
// FABBRIDGE - QUOTATION SERVICE
// Transactional quotation acceptance/rejection, duplicate order
// prevention, ownership validation, and tracking initiation
// =====================================================

import { db } from "./firebase.js";
import {
    collection,
    query,
    where,
    getDocs,
    doc,
    getDoc,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

/**
 * Normalize quotation status string for consistent comparisons.
 */
export function normalizeQuotationStatus(status) {
    const clean = String(status || "Waiting").trim().toLowerCase();
    if (clean === "accepted") return "accepted";
    if (clean === "rejected") return "rejected";
    return "waiting";
}

/**
 * Format Firestore timestamp / ISO string / Date to readable date text.
 */
export function formatQuotationDate(ts) {
    if (!ts) return "Recently";
    try {
        let date;
        if (typeof ts.toDate === "function") {
            date = ts.toDate();
        } else if (ts instanceof Date) {
            date = ts;
        } else if (typeof ts === "string" || typeof ts === "number") {
            date = new Date(ts);
        } else if (typeof ts.seconds === "number") {
            date = new Date(ts.seconds * 1000);
        } else {
            return "Recently";
        }

        if (isNaN(date.getTime())) return "Recently";
        return date.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
    } catch {
        return "Recently";
    }
}

/**
 * Extract numeric timestamp (ms) for sorting newest first.
 */
export function getTimestampMs(ts) {
    if (!ts) return 0;
    if (typeof ts.toMillis === "function") return ts.toMillis();
    if (typeof ts.toDate === "function") return ts.toDate().getTime();
    if (typeof ts.seconds === "number") return ts.seconds * 1000;
    const parsed = new Date(ts).getTime();
    return isNaN(parsed) ? 0 : parsed;
}

/**
 * Fetch all quotations belonging to a customer, sorted newest first.
 */
export async function fetchCustomerQuotations(customerId) {
    if (!customerId) return [];
    const snapshot = await getDocs(
        query(collection(db, "quotations"), where("customerId", "==", customerId))
    );

    const list = [];
    snapshot.forEach((docSnap) => {
        list.push({
            id: docSnap.id,
            ...docSnap.data()
        });
    });

    list.sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt));
    return list;
}

/**
 * Accept a quotation atomically:
 * - Enforces customer ownership
 * - Prevents duplicate acceptance for the same requirement
 * - Prevents duplicate manufacturing order creation via deterministic doc manufacturingOrders/{requirementId}
 * - Initializes the existing 8-stage manufacturing tracking workflow on the quotation
 * - Updates the requirement status & acceptedQuotationId
 * - Notifies the selected company
 */
export async function acceptQuotation(quotationId, currentUser) {
    if (!currentUser || !currentUser.uid) {
        throw new Error("You must be logged in to accept a quotation.");
    }
    if (!quotationId) {
        throw new Error("Quotation ID is required.");
    }

    const quotationRef = doc(db, "quotations", quotationId);
    const preSnap = await getDoc(quotationRef);
    if (!preSnap.exists()) {
        throw new Error("Quotation not found.");
    }

    const preData = preSnap.data();
    if (preData.customerId !== currentUser.uid) {
        throw new Error("Unauthorized: Only the customer who posted this requirement can accept its quotation.");
    }

    const requirementId = preData.requirementId;
    if (!requirementId) {
        throw new Error("Requirement ID is missing from this quotation.");
    }

    // Legacy safety check: ensure no other quotation for this requirement was already accepted
    const siblingQuotesSnap = await getDocs(
        query(collection(db, "quotations"), where("requirementId", "==", requirementId))
    );
    siblingQuotesSnap.forEach((sibDoc) => {
        const sibStatus = normalizeQuotationStatus(sibDoc.data().status);
        if (sibStatus === "accepted") {
            if (sibDoc.id === quotationId) {
                throw new Error("This quotation has already been accepted.");
            }
            throw new Error("Another quotation has already been accepted for this requirement.");
        }
    });

    const requirementRef = doc(db, "requirements", requirementId);
    const orderRef = doc(db, "manufacturingOrders", requirementId);
    const notifRef = doc(db, "notifications", `quote_accepted_${quotationId}`);

    await runTransaction(db, async (transaction) => {
        const qSnap = await transaction.get(quotationRef);
        if (!qSnap.exists()) {
            throw new Error("Quotation not found.");
        }

        const qData = qSnap.data();
        if (qData.customerId !== currentUser.uid) {
            throw new Error("Unauthorized: Only the requirement owner can accept this quotation.");
        }

        const currentStatus = normalizeQuotationStatus(qData.status);
        if (currentStatus === "accepted") {
            throw new Error("This quotation has already been accepted.");
        }
        if (currentStatus === "rejected") {
            throw new Error("A rejected quotation cannot be accepted.");
        }

        const reqSnap = await transaction.get(requirementRef);
        if (!reqSnap.exists()) {
            throw new Error("Associated requirement was not found.");
        }

        const reqData = reqSnap.data();
        const reqOwnerId = reqData.userId || reqData.customerId || "";
        if (reqOwnerId && reqOwnerId !== currentUser.uid) {
            throw new Error("Unauthorized: You do not own the requirement for this quotation.");
        }

        if (
            reqData.acceptedQuotationId ||
            String(reqData.status || "").trim().toLowerCase() === "accepted"
        ) {
            throw new Error("Only one quotation can be accepted per requirement.");
        }

        const orderSnap = await transaction.get(orderRef);
        if (orderSnap.exists()) {
            throw new Error("A manufacturing order has already been created for this requirement.");
        }

        const requirementTitle =
            qData.requirementTitle || reqData.title || reqData.requirementTitle || "the requirement";
        const manufacturerId =
            qData.manufacturerId || qData.companyId || qData.submittedBy || "";
        const manufacturerName =
            qData.manufacturerName || qData.companyName || "Manufacturer";

        transaction.update(quotationRef, {
            status: "Accepted",
            updatedAt: serverTimestamp(),
            acceptedAt: serverTimestamp(),
            respondedBy: currentUser.uid,
            manufacturingOrderId: requirementId,
            manufacturingStage: "Order Confirmed",
            manufacturingStagesCompleted: ["Order Confirmed"],
            manufacturingNotes: "Order confirmed. Manufacturing process initialized.",
            manufacturingUpdatedAt: serverTimestamp(),
            manufacturingHistory: [
                {
                    stage: "Order Confirmed",
                    note: "Order confirmed by customer.",
                    timestamp: new Date().toISOString()
                }
            ]
        });

        transaction.update(requirementRef, {
            status: "Accepted",
            acceptedQuotationId: quotationId,
            acceptedManufacturerId: manufacturerId,
            acceptedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        transaction.set(orderRef, {
            requirementId: requirementId,
            quotationId: quotationId,
            customerId: currentUser.uid,
            customerName: qData.customerName || "",
            manufacturerId: manufacturerId,
            manufacturerName: manufacturerName,
            requirementTitle: requirementTitle,
            price: qData.price || "",
            delivery: qData.delivery || "",
            currentStage: "Order Confirmed",
            stagesCompleted: ["Order Confirmed"],
            status: "Active",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        });

        if (manufacturerId) {
            transaction.set(notifRef, {
                userId: manufacturerId,
                type: "quotation_accepted",
                title: "Quotation Accepted",
                message: `Your quotation for "${requirementTitle}" has been accepted.`,
                quotationId: quotationId,
                requirementId: requirementId,
                requirementTitle: requirementTitle,
                customerId: currentUser.uid,
                actionUrl: "tracking.html",
                actionLabel: "Track Manufacturing",
                read: false,
                createdAt: serverTimestamp()
            });
        }
    });

    return { quotationId, requirementId, status: "Accepted" };
}

/**
 * Reject a quotation atomically:
 * - Enforces customer ownership
 * - Prevents rejecting already-accepted or already-rejected quotations
 * - Preserves requirement status so other quotations remain actionable
 * - Notifies the relevant company
 */
export async function rejectQuotation(quotationId, currentUser) {
    if (!currentUser || !currentUser.uid) {
        throw new Error("You must be logged in to reject a quotation.");
    }
    if (!quotationId) {
        throw new Error("Quotation ID is required.");
    }

    const quotationRef = doc(db, "quotations", quotationId);
    const notifRef = doc(db, "notifications", `quote_rejected_${quotationId}`);

    await runTransaction(db, async (transaction) => {
        const qSnap = await transaction.get(quotationRef);
        if (!qSnap.exists()) {
            throw new Error("Quotation not found.");
        }

        const qData = qSnap.data();
        if (qData.customerId !== currentUser.uid) {
            throw new Error("Unauthorized: Only the customer who posted this requirement can reject its quotation.");
        }

        const currentStatus = normalizeQuotationStatus(qData.status);
        if (currentStatus === "accepted") {
            throw new Error("An accepted quotation cannot be rejected.");
        }
        if (currentStatus === "rejected") {
            throw new Error("This quotation has already been rejected.");
        }

        const requirementId = qData.requirementId || "";
        const requirementTitle = qData.requirementTitle || "the requirement";
        const manufacturerId =
            qData.manufacturerId || qData.companyId || qData.submittedBy || "";

        transaction.update(quotationRef, {
            status: "Rejected",
            updatedAt: serverTimestamp(),
            rejectedAt: serverTimestamp(),
            respondedBy: currentUser.uid
        });

        if (manufacturerId) {
            transaction.set(notifRef, {
                userId: manufacturerId,
                type: "quotation_rejected",
                title: "Quotation Rejected",
                message: `Your quotation for "${requirementTitle}" has been rejected.`,
                quotationId: quotationId,
                requirementId: requirementId,
                requirementTitle: requirementTitle,
                customerId: currentUser.uid,
                actionUrl: "submitted-quotations.html",
                actionLabel: "View Quotations",
                read: false,
                createdAt: serverTimestamp()
            });
        }
    });

    return { quotationId, status: "Rejected" };
}
