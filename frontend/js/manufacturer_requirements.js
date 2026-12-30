import { auth, db } from "./firebase.js";
import { isSafeImageDataUrl, openImageLightbox } from "./image-base64.js";
import { isCompanyAccount } from "./categories.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

import {
    collection,
    getDocs, doc, getDoc
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";


const requirementsGrid =
    document.getElementById("requirementsGrid");

const searchInput =
    document.getElementById("searchInput");

const searchBtn =
    document.getElementById("searchBtn");


let requirements = [];
let currentUserId = null;
let isCurrentUserCompany = false;


// Check login
onAuthStateChanged(auth, async (user) => {

    if (!user) {

        alert("Please login first.");

        window.location.replace("login.html");

        return;

    }

    currentUserId = user.uid;

    try {
        const userSnap = await getDoc(doc(db, "users", user.uid));
        isCurrentUserCompany = userSnap.exists() && isCompanyAccount(userSnap.data());
    } catch (err) {
        console.error("Role lookup error:", err);
        isCurrentUserCompany = false;
    }

    await loadRequirements();

});


// Load requirements from Firebase
async function loadRequirements() {

    try {

        const snapshot =
            await getDocs(
                collection(db, "requirements")
            );


        requirements = [];


        snapshot.forEach((requirementDoc) => {

            const data =
                requirementDoc.data();


            requirements.push({

                id: requirementDoc.id,

                userId:
                    data.userId || "",

                title:
                    data.title || "Untitled Requirement",

                category:
                    data.category || "Not specified",

                description:
                    data.description || "No description available.",

                quantity:
                    data.quantity || "Not specified",

                budget:
                    data.budget || "0",

                deadline:
                    data.deadline || "Not specified",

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

        console.error(
            "Error loading requirements:",
            error
        );


        requirementsGrid.innerHTML = `

            <p class="no-results">

                Unable to load customer requirements.

            </p>

        `;

    }

}


// Display requirements
function displayRequirements(list) {

    requirementsGrid.innerHTML = "";


    if (list.length === 0) {

        requirementsGrid.innerHTML = `

            <p class="no-results">

                No customer requirements found.

            </p>

        `;

        return;

    }


    list.forEach((requirement) => {

        const card =
            document.createElement("div");


        card.className =
            "requirement-card";


        const hasDrawing = isSafeImageDataUrl(requirement.drawingImage);
        const drawingHtml = hasDrawing
            ? `<div style="margin: 10px 0;"><img src="${requirement.drawingImage}" alt="Requirement Drawing" class="req-drawing-img" style="width: 100%; max-height: 180px; object-fit: cover; border-radius: 8px; border: 1px solid #e2e8f0; cursor: pointer;"></div>`
            : "";

        card.innerHTML = `${drawingHtml}

            <h2>
                ${requirement.title}
            </h2>

            <p>
                <strong>Category:</strong>
                ${requirement.category}
            </p>

            <p>
                <strong>Description:</strong>
                ${requirement.description}
            </p>

            <p>
                <strong>Quantity:</strong>
                ${requirement.quantity}
            </p>

            <p>
                <strong>Budget:</strong>
                ₹${requirement.budget}
            </p>

            <p>
                <strong>Deadline:</strong>
                ${requirement.deadline}
            </p>

            <span class="requirement-status">
                ${requirement.status}
            </span>

            <button
                class="quote-btn"
                data-id="${requirement.id}">

                Submit Quotation

            </button>

        `;


        if (hasDrawing) {
            const drawingEl = card.querySelector(".req-drawing-img");
            if (drawingEl) {
                drawingEl.addEventListener("click", () => {
                    openImageLightbox(requirement.drawingImage, requirement.drawingName || requirement.title);
                });
            }
        }

        const quoteButton = card.querySelector(".quote-btn");
        if (quoteButton && (!isCurrentUserCompany || requirement.userId === currentUserId)) {
            quoteButton.remove();
        }
        if (quoteButton && isCurrentUserCompany && requirement.userId !== currentUserId) quoteButton.addEventListener(
            "click",
            () => {

                submitQuotation(
                    requirement
                );

            }
        );


        requirementsGrid.appendChild(card);

    });

}


// Search
function searchRequirements() {

    const searchText =
        searchInput.value
            .toLowerCase()
            .trim();


    if (searchText === "") {

        displayRequirements(
            requirements
        );

        return;

    }


    const filtered =
        requirements.filter(
            (requirement) => {

                return (

                    requirement.title
                        .toLowerCase()
                        .includes(searchText)

                    ||

                    requirement.category
                        .toLowerCase()
                        .includes(searchText)

                    ||

                    requirement.description
                        .toLowerCase()
                        .includes(searchText)

                );

            }
        );


    displayRequirements(filtered);

}


// Submit quotation
function submitQuotation(requirement) {

    if (!isCurrentUserCompany) {
        alert("Only registered companies can submit quotations.");
        return;
    }

    const params =
        new URLSearchParams({

            requirementId:
                requirement.id,

            requirementTitle:
                requirement.title,

            customerId:
                requirement.userId,

            budget:
                requirement.budget

        });


    window.location.href =
        `submit_quotation.html?${params.toString()}`;

}


// Search button
searchBtn.addEventListener(
    "click",
    searchRequirements
);


// Search while typing
searchInput.addEventListener(
    "input",
    searchRequirements
);

// Prevent back button from showing protected page after logout
window.addEventListener("pageshow", function (event) {
    if (event.persisted) {
        onAuthStateChanged(auth, (user) => {
            if (!user) window.location.replace("login.html");
        });
    }
});
