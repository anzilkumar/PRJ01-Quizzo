import {
    validatePasswordConfirmation,
    validateSignupPassword,
} from "../utils/validators.js";
import {
    bindPasswordVisibility,
    clearFieldError,
    showFieldError,
} from "../utils/formValidation.js";

const form = document.getElementById("change-password-form");
const newPassword = document.getElementById("new-password");
const confirmPassword = document.getElementById("confirm-password");
const successModal = document.getElementById("password-success-modal");
const continueButton = document.getElementById("continue-to-login-button");
if (form && newPassword && confirmPassword) {
    bindPasswordVisibility(
        document.getElementById("new-password-toggle"),
        newPassword,
    );
    bindPasswordVisibility(
        document.getElementById("confirm-password-toggle"),
        confirmPassword,
    );

    const validateNewPassword = () => {
        const result = validateSignupPassword(newPassword.value);
        if (result.valid) clearFieldError(newPassword);
        else showFieldError(newPassword, result.message);
        return result.valid;
    };

    const validateConfirmation = () => {
        const result = validatePasswordConfirmation(
            confirmPassword.value,
            newPassword.value,
        );
        if (result.valid) clearFieldError(confirmPassword);
        else showFieldError(confirmPassword, result.message);
        return result.valid;
    };

    newPassword.addEventListener("input", () => {
        validateNewPassword();
        if (confirmPassword.value) validateConfirmation();
    });
    newPassword.addEventListener("blur", validateNewPassword);
    confirmPassword.addEventListener("input", validateConfirmation);
    confirmPassword.addEventListener("blur", validateConfirmation);

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const passwordIsValid = validateNewPassword();
        const confirmationIsValid = validateConfirmation();

        if (!passwordIsValid) {
            newPassword.focus();
            return;
        }
        if (!confirmationIsValid) {
            confirmPassword.focus();
            return;
        }

        const button = document.getElementById("update-password-button");
        if (button) button.disabled = true;
        try {
            const response = await fetch("/change-password", {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify({ newPassword: newPassword.value, confirmPassword: confirmPassword.value }),
            });
            const result = await response.json();
            if (!response.ok) {
                const target = result.field === "confirmPassword" ? confirmPassword : newPassword;
                if (result.field) showFieldError(target, result.message);
                else {
                    let notice = document.getElementById("password-reset-error");
                    if (!notice) {
                        notice = document.createElement("p");
                        notice.id = "password-reset-error";
                        notice.className = "form-field-error";
                        notice.setAttribute("role", "alert");
                        form.prepend(notice);
                    }
                    notice.textContent = result.message || "Unable to reset your password.";
                    notice.hidden = false;
                }
                return;
            }
            if (continueButton && typeof result.redirect === "string") {
                continueButton.dataset.redirect = result.redirect;
            }
            if (successModal) successModal.hidden = false;
        } catch {
            let notice = document.getElementById("password-reset-error");
            if (!notice) {
                notice = document.createElement("p");
                notice.id = "password-reset-error";
                notice.className = "form-field-error";
                notice.setAttribute("role", "alert");
                form.prepend(notice);
            }
            notice.textContent = "Unable to reset your password. Please try again.";
            notice.hidden = false;
        } finally {
            if (button) button.disabled = false;
        }
    });
}

continueButton?.addEventListener("click", () =>
    window.location.assign(continueButton.dataset.redirect || "/"),
);
