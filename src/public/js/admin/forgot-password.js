import { normalizeEmail, validateEmail } from "../utils/validators.js";
import { bindFieldValidation } from "../utils/formValidation.js";

const email = document.getElementById("admin-recovery-email");
const form = document.getElementById("admin-forgot-form");
const transferKey = "quizzo-admin-recovery-email";

if (email) {
    try {
        const carriedEmail = sessionStorage.getItem(transferKey);
        sessionStorage.removeItem(transferKey);
        if (carriedEmail) email.value = carriedEmail;
    } catch {}
}

if (email && form) {
    const validateEmailField = bindFieldValidation(email, validateEmail, {
        normalize: normalizeEmail,
    });

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!validateEmailField()) return;
        const button = form.querySelector('[type="submit"]');
        const buttonText = button && Array.from(button.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const originalButtonText = buttonText?.textContent;
        button.disabled = true;
        if (buttonText) buttonText.textContent = "Sending...";
        try {
            const normalizedEmail = normalizeEmail(email.value);
            const response = await fetch("/admin/forgot-password", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ email: normalizedEmail }) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.message || "Unable to send a recovery code.");
            try { sessionStorage.setItem(transferKey, normalizedEmail); } catch {}
            window.location.assign(result.redirect);
        } catch (error) {
            const target = document.getElementById("admin-recovery-email-error");
            target.textContent = error.message; target.hidden = false;
            if (buttonText) buttonText.textContent = originalButtonText;
            button.disabled = false;
        }
    });
}
