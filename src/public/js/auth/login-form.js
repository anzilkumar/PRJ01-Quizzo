import {
    validateEmail,
    normalizeEmail,
    validateSigninPassword,
} from "../utils/validators.js";
import {
    bindFieldValidation,
    bindEnterNavigation,
    validateForm,
    bindPasswordVisibility,
} from "../utils/formValidation.js";

const form = document.getElementById("login-form");
if (form) {
    const email = form.elements.email;
    const password = form.elements.password;
    const button = document.getElementById("btn-login");
    const loginError = document.getElementById("login-error");
    const googleErrorMessages = {
        account_exists: "A Quizzo account already exists. Please sign in instead.",
        signup_required: "No Quizzo account is linked to this Google identity. Please sign up first.",
        not_google_linked: "This account uses another sign-in method. Sign in with your previously registered method.",
        unavailable: "This account is not eligible to sign in.",
        cancelled: "Google sign-in was cancelled.",
        failed: "Google sign-in could not be completed. Please try again.",
    };
    const googleError = new URLSearchParams(window.location.search).get("googleError");
    if (googleErrorMessages[googleError] && loginError) {
        loginError.querySelector("#login-error-message").textContent =
            googleErrorMessages[googleError];
        loginError.hidden = false;
    }
    document.getElementById("btn-google")?.addEventListener("click", () => {
        window.location.assign("/auth/google?flow=login");
    });
    const fields = [
        {
            input: email,
            validate: bindFieldValidation(email, validateEmail, {
                normalize: normalizeEmail,
            }),
        },
        {
            input: password,
            validate: bindFieldValidation(password, validateSigninPassword),
        },
    ];
    bindPasswordVisibility(
        document.getElementById("password-toggle"),
        password,
    );

    let submitting = false;
    const submit = () => {
        if (submitting || !validateForm(fields, form)) return;
        form.requestSubmit(button || undefined);
    };
    bindEnterNavigation(fields, form, submit);
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!validateForm(fields, form)) {
            return;
        }
        if (submitting) return;
        submitting = true;
        if (loginError) {
            loginError.hidden = true;
            loginError.querySelector("#login-error-message").textContent = "";
        }
        if (button) {
            button.setAttribute("aria-busy", "true");
            button.disabled = true;
        }

        try {
            const response = await fetch(form.action, {
                method: form.method,
                headers: { Accept: "application/json" },
                body: new URLSearchParams(new FormData(form)),
                credentials: "same-origin",
            });
            const result = await response.json();

            if (response.ok && result.success) {
                if (result.verificationRequired) {
                    try {
                        sessionStorage.setItem(
                            "quizzo-verification-email",
                            normalizeEmail(email.value),
                        );
                    } catch {
                        if (loginError) {
                            loginError.querySelector(
                                "#login-error-message",
                            ).textContent =
                                "Unable to continue email verification. Please try again.";
                            loginError.hidden = false;
                        }
                        return;
                    }
                }
                window.location.assign(result.redirect || "/home");
                return;
            }

            if (loginError) {
                loginError.querySelector("#login-error-message").textContent =
                    result.message || "Unable to sign in. Please try again.";
                loginError.hidden = false;
            }
        } catch {
            if (loginError) {
                loginError.querySelector("#login-error-message").textContent =
                    "Unable to sign in right now. Please try again.";
                loginError.hidden = false;
            }
        } finally {
            submitting = false;
            if (button) {
                button.removeAttribute("aria-busy");
                button.disabled = false;
            }
        }
    });
    button?.addEventListener("click", (event) => {
        if (!validateForm(fields, form)) event.preventDefault();
    });
}
