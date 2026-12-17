import { validatePasswordConfirmation, validateSignupPassword } from "../utils/validators.js";
import { bindFieldValidation, showFieldError } from "../utils/formValidation.js";

const root = document.querySelector("[data-profile-password]");
if (root) {
    const send = root.querySelector("[data-password-send]");
    const otpForm = root.querySelector("[data-password-otp]");
    const passwordForm = root.querySelector("[data-password-form]");
    const newPasswordInput = passwordForm.elements.namedItem("newPassword");
    const confirmPasswordInput = passwordForm.elements.namedItem("confirmPassword");
    const validateNewPassword = bindFieldValidation(newPasswordInput, validateSignupPassword);
    const validateConfirmPassword = bindFieldValidation(
        confirmPasswordInput,
        (value) => {
            const error = validatePasswordConfirmation(value, newPasswordInput.value);
            return { valid: !error, message: error || "" };
        },
    );
    newPasswordInput.addEventListener("input", validateConfirmPassword);
    const digits = [...root.querySelectorAll("[data-password-digit]")];
    const resend = root.querySelector("[data-password-resend]");
    const emailDisplay = root.querySelector("[data-password-email]");
    let email = "";
    let cooldownTimer;
    const initialStage = root.dataset.initialStage || "send";
    const sendStage = send.closest("[data-password-stage]");
    const request = async (url, body = {}) => {
        const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
        const result = await response.json();
        if (!response.ok || !result.success) {
            const error = new Error(result.message || "Unable to complete this request.");
            error.field = result.field;
            throw error;
        }
        return result;
    };
    const message = (text) => { const el = root.querySelector("[data-profile-password-message]"); if (el) el.textContent = text; };
    const startCooldown = (state) => {
        clearInterval(cooldownTimer);
        const until = Date.parse(state.resendAvailableAt || "") - Date.parse(state.serverTime || "");
        const end = performance.now() + Math.max(0, until);
        const update = () => {
            const seconds = Math.max(0, Math.ceil((end - performance.now()) / 1000));
            resend.disabled = seconds > 0;
            root.querySelector("[data-password-countdown]").textContent = seconds ? `Resend Code in ${seconds}s` : "Resend Code";
            if (!seconds) clearInterval(cooldownTimer);
        };
        update();
        if (end > performance.now()) cooldownTimer = setInterval(update, 1000);
    };
    email = root.dataset.profileEmail || "";
    if (emailDisplay) emailDisplay.textContent = email;
    if (initialStage === "otp") {
        sendStage.hidden = true;
        otpForm.hidden = false;
        const until = Date.parse(root.dataset.resendAvailableAt || "") - Date.parse(root.dataset.serverTime || "");
        startCooldown({ resendAvailableAt: new Date(Date.now() + Math.max(0, until)).toISOString(), serverTime: new Date().toISOString() });
    } else if (initialStage === "password") {
        sendStage.hidden = true;
        passwordForm.hidden = false;
        root.querySelector("[data-password-description]").textContent = "Choose a new password for your account.";
    }
    send.addEventListener("click", async () => {
        send.disabled = true;
        const label = send.innerHTML;
        send.textContent = "Sending…";
        message("");
        try {
            const state = await request("/profile/change-password/start");
            email = state.email;
            emailDisplay.textContent = email;
            send.closest("[data-password-stage]").hidden = true;
            otpForm.hidden = false;
            startCooldown(state);
            digits[0].focus();
        } catch (error) { message(error.message); }
        finally { send.innerHTML = label; send.disabled = false; window.lucide?.createIcons(); }
    });
    digits.forEach((input, index) => {
        input.addEventListener("input", () => {
            input.value = input.value.replace(/\D/g, "").slice(-1);
            if (input.value) digits[index + 1]?.focus();
        });
        input.addEventListener("keydown", (event) => { if (event.key === "Backspace" && !input.value) digits[index - 1]?.focus(); });
        input.addEventListener("paste", (event) => {
            event.preventDefault();
            const value = event.clipboardData.getData("text").trim();
            if (/^\d{6}$/.test(value)) { digits.forEach((d, i) => d.value = value[i]); digits[5].focus(); }
        });
    });
    otpForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = otpForm.querySelector('[type="submit"]');
        button.disabled = true;
        try {
            await request("/profile/change-password/verify", { otp: digits.map((d) => d.value).join("") });
            otpForm.hidden = true;
            passwordForm.hidden = false;
            root.querySelector("[data-password-description]").textContent = "Choose a new password for your account.";
        } catch (error) { message(error.message); }
        finally { button.disabled = false; }
    });
    resend.addEventListener("click", async () => {
        resend.disabled = true;
        message("");
        try { startCooldown(await request("/profile/change-password/resend")); }
        catch (error) {
            message(error.message);
            resend.disabled = false;
            if (error.message.toLowerCase().includes("expired")) {
                otpForm.hidden = true;
                sendStage.hidden = false;
            }
        }
    });
    passwordForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const passwordValid = validateNewPassword();
        const confirmationValid = validateConfirmPassword();
        if (!passwordValid || !confirmationValid) {
            (passwordValid ? confirmPasswordInput : newPasswordInput).focus();
            return;
        }
        const next = newPasswordInput.value;
        const confirm = confirmPasswordInput.value;
        const button = passwordForm.querySelector('[type="submit"]');
        button.disabled = true;
        message("");
        try {
            const result = await request("/profile/change-password/confirm", { newPassword: next, confirmPassword: confirm });
            window.location.assign(result.redirect);
        } catch (error) {
            if (error.field === "newPassword") showFieldError(newPasswordInput, error.message);
            else if (error.field === "confirmPassword") showFieldError(confirmPasswordInput, error.message);
            else message(error.message);
        }
        finally { button.disabled = false; }
    });
}
