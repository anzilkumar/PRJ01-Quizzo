import {
    normalizeEmail,
    validateEmail,
    validateSigninPassword,
} from "../utils/validators.js";
import { bindFieldValidation, bindEnterNavigation } from "../utils/formValidation.js";

const form = document.querySelector("[data-login-form]");

if (form) {
    const email = form.querySelector("#admin-email");
    const password = form.querySelector("#admin-password");

    const validateEmailField = bindFieldValidation(
        email,
        (value) => {
            const result = validateEmail(value);
            email.dataset.valid = String(result.valid);
            return result;
        },
        { normalize: normalizeEmail },
    );

    const validatePasswordField = bindFieldValidation(password, (value) => {
        const result = validateSigninPassword(value);
        const valid = result.valid;
        password.dataset.valid = String(valid);
        return result;
    });

    const fields = [
        { input: email, validate: validateEmailField },
        { input: password, validate: validatePasswordField },
    ];
    bindEnterNavigation(fields, form, () => form.requestSubmit());
    const message = form.querySelector("[data-login-message]");
    const messageText = message.querySelector("[data-login-error-text]");
    const showLoginError = (text) => {
        messageText.textContent = text;
        message.hidden = false;
    };
    const clearLoginError = () => {
        messageText.textContent = "";
        message.hidden = true;
    };
    form.querySelectorAll("#admin-email, #admin-password").forEach((input) =>
        input.addEventListener("input", clearLoginError),
    );

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const emailValid = validateEmailField();
        const passwordValid = validatePasswordField();
        if (!emailValid || !passwordValid) return;
        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        clearLoginError();
        try {
            const response = await fetch("/admin/login", {
                method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    email: normalizeEmail(email.value),
                    password: password.value,
                    rememberMe: form.elements.namedItem("rememberMe").checked,
                }),
            });
            const contentType = response.headers.get("content-type") || "";
            if (!contentType.toLowerCase().includes("application/json")) {
                showLoginError("Unable to sign in right now. Please try again.");
                return;
            }
            let result;
            try {
                result = await response.json();
            } catch {
                showLoginError("Unable to sign in right now. Please try again.");
                return;
            }
            if (!response.ok || result?.success !== true) {
                const safeMessage = response.status >= 500
                    ? "Unable to sign in right now. Please try again."
                    : result?.message || "Invalid email or password.";
                showLoginError(safeMessage);
                return;
            }
            window.location.assign(result.redirect || "/admin/dashboard");
        } catch {
            showLoginError("Unable to sign in right now. Please try again.");
        } finally {
            button.disabled = false;
            button.removeAttribute("aria-busy");
        }
    });
}
