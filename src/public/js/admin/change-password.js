import {
    validatePasswordConfirmation,
    validateSignupPassword,
} from "../utils/validators.js";
import {
    bindPasswordVisibility,
    clearFieldError,
    showFieldError,
} from "../utils/formValidation.js";

const form = document.getElementById("admin-change-password-form");
const newPassword = document.getElementById("admin-new-password");
const confirmPassword = document.getElementById("admin-confirm-password");

if (form && newPassword && confirmPassword) {
    let confirmationTouched = false;

    bindPasswordVisibility(
        document.querySelector('[aria-controls="admin-new-password"]'),
        newPassword,
    );
    bindPasswordVisibility(
        document.querySelector('[aria-controls="admin-confirm-password"]'),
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
        if (confirmationTouched) validateConfirmation();
    });
    newPassword.addEventListener("blur", validateNewPassword);
    confirmPassword.addEventListener("input", () => {
        confirmationTouched = true;
        validateConfirmation();
    });
    confirmPassword.addEventListener("blur", () => {
        confirmationTouched = true;
        validateConfirmation();
    });

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        confirmationTouched = true;
        const passwordValid = validateNewPassword();
        const confirmationValid = validateConfirmation();
        if (!passwordValid) {
            newPassword.focus();
            return;
        }
        if (!confirmationValid) {
            confirmPassword.focus();
            return;
        }

        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        try {
            const response = await fetch("/admin/change-password", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ newPassword: newPassword.value, confirmPassword: confirmPassword.value }) });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || "Unable to update password.");
            document.getElementById("admin-password-success")?.showModal();
        } catch (error) {
            const target = document.getElementById("admin-new-password-error");
            target.textContent = error.message;
            target.hidden = false;
        } finally { button.disabled = false; }
    });
}
