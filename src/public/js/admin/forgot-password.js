import { normalizeEmail, validateEmail } from "../utils/validators.js";
import { bindFieldValidation } from "../utils/formValidation.js";

// TODO [ADMIN-RECOVERY-UI-01]: CONNECT ADMIN RECOVERY REQUEST TO THE SERVER
// Priority: HIGH
// Depends on: ADMIN-PASSWORD-01 and authorized admin recovery policy
// Implementation steps: POST the normalized address; display a generic safe result; preserve field errors;
// do not store recovery proof or navigate to the next stage based only on client validation.
// Responsibility: this script validates/display input; admin recovery route/service issue OTP and state.
// Expected outcome: an admin recovery request advances only after server acceptance.
// Completion criteria: valid, malformed, rate-limited, and unknown-address requests are safely handled.
// Concepts: account enumeration, client/server boundary, rate limiting.
const email = document.getElementById("admin-recovery-email");
const form = document.getElementById("admin-forgot-form");

if (email && form) {
    const validateEmailField = bindFieldValidation(email, validateEmail, {
        normalize: normalizeEmail,
    });

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!validateEmailField()) return;

        // Validating the email format does not send an administrative recovery code.
        // The server-verified recovery flow is documented in the admin-auth TODO.
    });
}
