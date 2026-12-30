import { auth, db } from "./firebase.js";
import { isSafeImageDataUrl, openImageLightbox } from "./image-base64.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";

const requirementsTable =
    document.getElementById("requirementsTable");

const searchInput =
    document.getElementById("searchInput");

const logoutBtn =
    document.getElementById("logoutBtn");

let requirements = [];


// Check Login

onAuthStateChanged(auth, async (user) => {

    if (!user) {

        window.location.replace("login.html");

        return;

    }

    await loadRequirements();

});


// Load Requirements

async function loadRequirements() {

    try {

        const snapshot =
            await getDocs(
                collection(db, "requirements")
            );

        requirements = [];

        snapshot.forEach((doc) => {

            const data = doc.data();

            requirements.push({

                customer:
                    data.customerEmail || "-",

                title:
                    data.title || "-",

                category:
                    data.subcategory ? `${data.category || "-"} (${data.subcategory})` : (data.category || "-"),

                quantity:
                    data.quantity || "-",

                budget:
                    data.budget || "-",

                deadline:
                    data.deadline || "-",

                status:
                    data.status || "Pending",

                drawingImage:
                    data.drawingImage || "",

                drawingName:
                    data.drawingName || ""

            });

        });

        displayRequirements(requirements);

    }

    catch (error) {

        console.error(error);

        requirementsTable.innerHTML = `

            <tr>

                <td colspan="7"
                    class="loading">

                    Error loading requirements.

                </td>

            </tr>

        `;

    }

}


// Display

function displayRequirements(list) {

    requirementsTable.innerHTML = "";

    if (list.length === 0) {

        requirementsTable.innerHTML = `

            <tr>

                <td colspan="7"
                    class="loading">

                    No requirements found.

                </td>

            </tr>

        `;

        return;

    }

    list.forEach((item) => {

        let statusClass =
            item.status
                .toLowerCase();

        const hasDrawing = isSafeImageDataUrl(item.drawingImage);
        const tr = document.createElement("tr");

        tr.innerHTML = `

                <td>${item.customer}</td>

                <td>
                    ${item.title}
                    ${hasDrawing ? `<br><button type="button" class="admin-view-drawing-btn" style="margin-top: 4px; display: inline-flex; align-items: center; gap: 5px; background: #eff6ff; color: #2563eb; border: 1px solid #bfdbfe; border-radius: 5px; padding: 2px 7px; font-size: 11px; font-weight: 600; cursor: pointer;"><img src="${item.drawingImage}" alt="" style="width: 18px; height: 18px; object-fit: cover; border-radius: 3px;"> View Image</button>` : ""}
                </td>

                <td>${item.category}</td>

                <td>${item.quantity}</td>

                <td>₹${item.budget}</td>

                <td>${item.deadline}</td>

                <td>

                    <span class="${statusClass}">

                        ${item.status}

                    </span>

                </td>

        `;

        if (hasDrawing) {
            const btn = tr.querySelector(".admin-view-drawing-btn");
            if (btn) {
                btn.addEventListener("click", () => {
                    openImageLightbox(item.drawingImage, item.drawingName || item.title);
                });
            }
        }

        requirementsTable.appendChild(tr);

    });

}


// Search

searchInput.addEventListener(
    "input",
    () => {

        const text =
            searchInput.value
                .toLowerCase();

        const filtered =
            requirements.filter((item) =>

                item.title
                    .toLowerCase()
                    .includes(text)

                ||

                item.customer
                    .toLowerCase()
                    .includes(text)

                ||

                item.category
                    .toLowerCase()
                    .includes(text)

            );

        displayRequirements(filtered);

    }
);


// Logout

logoutBtn.addEventListener(
    "click",
    async () => {

        await signOut(auth);
            localStorage.clear();
            sessionStorage.clear();
            document.cookie.split(";").forEach((c) => { document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/"); });
            window.location.replace("login.html");

    }
);

// Prevent back button from showing protected page after logout
window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
        onAuthStateChanged(auth, (user) => {
            if (!user) window.location.replace("login.html");
        });
    }
});
