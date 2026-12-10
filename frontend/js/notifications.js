import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

import {
    doc,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

import {
    fetchUserNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    getNotificationIcon,
    formatNotificationDate,
    getNotificationActions,
    navigateAndMarkNotificationRead
} from "./notification-service.js";


// ==========================================
// ELEMENTS
// ==========================================

const notificationList =
    document.getElementById("notificationList");

const noNotifications =
    document.getElementById("noNotifications");

const markAllBtn =
    document.getElementById("markAllBtn");

const notificationCountElement =
    document.getElementById("notificationCount");


// ==========================================
// LOGIN CHECK
// ==========================================

onAuthStateChanged(
    auth,
    async (user) => {

        if (!user) {

            window.location.href =
                "login.html";

            return;

        }

        await loadNotifications(
            user.uid
        );

    }
);


// ==========================================
// LOAD NOTIFICATIONS
// ==========================================

async function loadNotifications(userId) {

    try {

        const { notifications, unreadCount } = await fetchUserNotifications(userId);

        if (notificationCountElement) {
            notificationCountElement.textContent = unreadCount;
        }

        notificationList.innerHTML = "";


        // ==================================
        // NO NOTIFICATIONS
        // ==================================

        if (notifications.length === 0) {

            notificationList.style.display =
                "none";

            noNotifications.style.display =
                "flex";

            return;

        }


        notificationList.style.display =
            "flex";

        noNotifications.style.display =
            "none";


        // ==================================
        // DISPLAY
        // ==================================

        notifications.forEach((data) => {

            const notificationId = data.id;
            const isRead = data.read === true;
            const icon = getNotificationIcon(data.type);
            const dateText = formatNotificationDate(data.createdAt);
            const actions = getNotificationActions(data);

            const card = document.createElement("div");
            card.className = "notification-card";

            if (!isRead) {
                card.classList.add("unread");
            }

            card.innerHTML = `

                <div class="icon">
                    ${icon}
                </div>

                <div class="content">

                    <h3>
                        ${escapeHTML(data.title || "Notification")}
                        ${data.requirementCategory ? `
                            <span class="notif-category-pill">${escapeHTML(data.requirementCategory)}</span>
                        ` : ""}
                    </h3>

                    <p>
                        ${escapeHTML(data.message || "You have a new notification.")}
                    </p>

                    <span>
                        ${escapeHTML(dateText)}
                    </span>

                    <div class="notification-actions">

                        ${actions.primaryUrl ? `
                            <a
                                href="${escapeHTML(actions.primaryUrl)}"
                                class="notif-link-btn"
                                data-open-id="${escapeHTML(notificationId)}"
                            >
                                ${escapeHTML(actions.primaryLabel)}
                            </a>
                        ` : ""}

                        ${actions.secondaryUrl ? `
                            <a
                                href="${escapeHTML(actions.secondaryUrl)}"
                                class="notif-link-btn secondary-action"
                                data-open-id="${escapeHTML(notificationId)}"
                            >
                                ${escapeHTML(actions.secondaryLabel)}
                            </a>
                        ` : ""}

                        ${
                            !isRead
                            ? `
                                <button
                                    class="read-btn"
                                    onclick="markAsRead('${escapeHTML(notificationId)}')"
                                >
                                    ✓ Mark as Read
                                </button>
                            `
                            : `
                                <span class="read-status">
                                    ✓ Read
                                </span>
                            `
                        }

                        <button
                            class="delete-btn"
                            onclick="deleteNotification('${escapeHTML(notificationId)}')"
                        >
                            🗑 Delete
                        </button>

                    </div>

                </div>

            `;

            notificationList.appendChild(card);

        });

    }

    catch (error) {

        console.error(
            "Notification loading error:",
            error
        );

        notificationList.innerHTML = `

            <div class="notification-card">

                <div class="icon">
                    ⚠️
                </div>

                <div class="content">

                    <h3>
                        Unable to Load Notifications
                    </h3>

                    <p>
                        ${escapeHTML(error.message)}
                    </p>

                </div>

            </div>

        `;

    }

}

if (notificationList) {
    notificationList.addEventListener("click", async (event) => {
        const openLink = event.target.closest("[data-open-id]");
        if (!openLink) return;
        const notifId = openLink.dataset.openId;
        await navigateAndMarkNotificationRead(event, openLink, notifId);
    });
}


// ==========================================
// MARK ONE AS READ
// ==========================================

window.markAsRead =
async function (
    notificationId
) {

    try {

        await markNotificationAsRead(notificationId);

        const user =
            auth.currentUser;

        if (user) {

            await loadNotifications(
                user.uid
            );

        }

    }

    catch (error) {

        console.error(
            "Mark as read error:",
            error
        );

        alert(
            "Unable to mark notification as read."
        );

    }

};


// ==========================================
// MARK ALL AS READ
// ==========================================

if (markAllBtn) {
    markAllBtn.addEventListener(
        "click",
        async () => {

            try {

                const user =
                    auth.currentUser;

                if (!user) {
                    return;
                }

                await markAllNotificationsAsRead(user.uid);

                await loadNotifications(
                    user.uid
                );

                alert(
                    "All notifications marked as read."
                );

            }

            catch (error) {

                console.error(
                    "Mark all as read error:",
                    error
                );

                alert(
                    "Unable to mark all notifications as read."
                );

            }

        }
    );
}


// ==========================================
// DELETE NOTIFICATION
// ==========================================

window.deleteNotification =
async function (
    notificationId
) {

    try {

        const confirmDelete =
            confirm(
                "Delete this notification?"
            );

        if (!confirmDelete) {
            return;
        }

        await deleteDoc(
            doc(
                db,
                "notifications",
                notificationId
            )
        );

        const user =
            auth.currentUser;

        if (user) {

            await loadNotifications(
                user.uid
            );

        }

    }

    catch (error) {

        console.error(
            "Delete notification error:",
            error
        );

        alert(
            "Unable to delete notification."
        );

    }

};

function escapeHTML(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
