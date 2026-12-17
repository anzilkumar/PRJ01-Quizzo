import { normalizeEmail, validateEmail } from "../utils/validators.js";
import { bindFieldValidation, showFieldError } from "../utils/formValidation.js";

const transferKey = "quizzo-recovery-email";
const email = document.getElementById("forgot-email");
const form = document.getElementById("forgot-password-form");

if (email?.readOnly) {
    try { sessionStorage.removeItem(transferKey); } catch {}
} else if (email) {
    try {
        const transferredEmail = sessionStorage.getItem(transferKey);
        sessionStorage.removeItem(transferKey);
        if (transferredEmail) email.value = transferredEmail;
    } catch {
        // The recovery form remains usable when browser storage is unavailable.
    }
}

if (email && form) {
    const validateEmailField = bindFieldValidation(email, validateEmail, { normalize: normalizeEmail });
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!validateEmailField()) return email.focus();

        const button = document.getElementById("send-code-button");
        const label = button?.querySelector(".btn-login-label");
        if (button) button.disabled = true;
        if (label) label.textContent = "Sending...";
        try {
            const response = await fetch("/forgot-password", {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ email: normalizeEmail(email.value) }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || "Enter a valid email address.");
            try { sessionStorage.setItem(transferKey, normalizeEmail(email.value)); } catch {}
            window.location.assign("/verify-code");
        } catch (error) {
            showFieldError(email, error.message || "Unable to send a code. Please try again.");
        } finally {
            if (button) button.disabled = false;
            if (label) label.textContent = "Send Code";
        }
    });
}
