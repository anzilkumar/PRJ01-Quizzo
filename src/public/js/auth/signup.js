import {
    validateFullName,
    validateEmail,
    normalizeEmail,
    validateSignupPassword,
} from "../utils/validators.js";

import {
    bindFieldValidation,
    bindEnterNavigation,
    validateForm,
    bindPasswordVisibility,
} from "../utils/formValidation.js";

const form = document.getElementById("signup-form");
if (form) {
    const name = form.elements.name;
    const email = form.elements.email;
    const password = form.elements.password;
    const referralCode = form.elements.referralCode;
    const button = document.getElementById("btn-signup");
    const validateName = bindFieldValidation(name, validateFullName, {
        normalize: (value) => value.replace(/ {2,}/g, " "),
    });
    const validateEmailField = bindFieldValidation(email, validateEmail, {
        normalize: normalizeEmail,
    });
    const validatePassword = bindFieldValidation(
        password,
        validateSignupPassword,
    );
    const validateReferralCode = () => {
        referralCode.value = referralCode.value.trim();
        return true;
    };

    const fields = [
        { input: name, validate: validateName },
        { input: email, validate: validateEmailField },
        { input: password, validate: validatePassword },
        { input: referralCode, validate: validateReferralCode },
    ];
    bindPasswordVisibility(
        document.getElementById("password-toggle"),
        password,
    );

    let submitted = false;
    const errorNotice = document.getElementById("signup-error-notice");
    const errorNoticeMessage = document.getElementById(
        "signup-error-notice-message",
    );
    document.getElementById("btn-google-signup")?.addEventListener("click", () => {
        window.location.assign("/auth/google?flow=signup");
    });
    const hideErrorNotice = () => {
        if (!errorNotice) return;
        errorNotice.hidden = true;
        if (errorNoticeMessage) {
            errorNoticeMessage.textContent =
                "Unable to complete signup. Please try again.";
        }
    };

    const showErrorNotice = (errorMessage) => {
        if (!errorNotice) return;
        if (errorNoticeMessage) errorNoticeMessage.textContent = errorMessage;
        errorNotice.hidden = false;
    };

    const googleErrorMessages = {
        account_exists:
            "A Quizzo account already exists. Sign in using your previously registered method.",
        unavailable: "This account is not eligible to sign in.",
        cancelled: "Google sign-in was cancelled.",
        failed: "Google sign-in could not be completed. Please try again.",
    };
    const googleError = new URLSearchParams(window.location.search).get("googleError");
    if (googleErrorMessages[googleError]) showErrorNotice(googleErrorMessages[googleError]);

    const resetSubmission = () => {
        submitted = false;
        if (button) button.disabled = false;
    };

    const clearServerErrors = () => {
        fields.forEach(({ input }) => {
            const errorElement = document.getElementById(`${input.name}-error`);

            input.removeAttribute("aria-invalid");
            if (errorElement) {
                errorElement.textContent = "";
                errorElement.hidden = true;
            }
        });
    };

    const displayServerErrors = (errors) => {
        let displayedCount = 0;

        Object.entries(errors).forEach(([field, error]) => {
            const errorElement = document.getElementById(`${field}-error`);
            const input = fields.find(({ input: fieldInput }) => fieldInput.name === field)?.input;

            if (errorElement && input && typeof error === "string") {
                errorElement.textContent = error;
                errorElement.hidden = false;
                input.setAttribute("aria-invalid", "true");
                displayedCount += 1;
            }
        });

        return displayedCount;
    };

    const submit = async () => {
        if (submitted) return;
        hideErrorNotice();
        if (!validateForm(fields, form)) return;

        submitted = true;
        clearServerErrors();

        if (button) button.disabled = true;

        try {
            const formData = new FormData(form);

            const response = await fetch("/signup", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(Object.fromEntries(formData.entries())),
            });

            let result;
            try {
                result = await response.json();
            } catch {
                showErrorNotice("Unable to complete signup. Please try again.");
                resetSubmission();
                return;
            }

            if (!response.ok || result?.success !== true) {
                if (
                    response.status < 500 &&
                    result?.errors &&
                    typeof result.errors === "object" &&
                    !Array.isArray(result.errors)
                ) {
                    const displayedCount = displayServerErrors(result.errors);
                    if (displayedCount > 0) {
                        resetSubmission();
                        return;
                    }
                }

                const serverMessage =
                    response.status >= 500
                        ? "Unable to complete signup. Please try again."
                        : typeof result?.message === "string" && result.message.trim()
                          ? result.message
                          : "Signup failed. Please check your details and try again.";
                showErrorNotice(serverMessage);
                resetSubmission();
                return;
            }

            try {
                sessionStorage.setItem(
                    "quizzo-verification-email",
                    normalizeEmail(email.value),
                );
            } catch {
                showErrorNotice("Unable to complete signup. Please try again.");
                return;
            }

            window.location.replace("/verify-email");
            return;
        } catch {
            showErrorNotice("Unable to complete signup. Please try again.");
            resetSubmission();
        }
    };

    bindEnterNavigation(fields, form, submit);

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        submit();
    });
}
