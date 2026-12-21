import { normalizeEmail, validateEmail } from "../utils/validators.js";
import { bindFieldValidation, showFieldError } from "../utils/formValidation.js";

const endpoint = "/profile/change-email";
const card = document.querySelector(".email-change-card");
const message = document.querySelector("[data-email-message]");
const currentForm = document.querySelector("[data-current-form]");
const newEmailForm = document.querySelector("[data-new-email-form]");
const newEmailInput = newEmailForm.elements.email;
const newOtpForm = document.querySelector("[data-new-otp-form]");
let stage = card.dataset.initialStep;
let proposedEmail = normalizeEmail(newEmailInput.value);
const validateNewEmail = bindFieldValidation(newEmailInput, validateEmail, { normalize: normalizeEmail });

function showMessage(text, error = false) {
    message.textContent = text;
    message.classList.toggle("is-error", error);
    message.classList.toggle("is-success", !error);
    message.hidden = !text && stage !== "new-otp";
}

function clearMessage() {
    showMessage("");
}

async function post(path, data = {}) {
    const response = await fetch(`${endpoint}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
        const error = new Error(result.message || "Unable to complete this request.");
        error.status = response.status;
        error.field = result.field;
        error.resendState = result;
        throw error;
    }
    return result;
}

function startCooldown(button, result) {
    const availableAt = Date.parse(result.resendAvailableAt || "");
    const serverAt = Date.parse(result.serverTime || "");
    const until = performance.now() + Math.max(0, availableAt - serverAt);
    const countdown = button.querySelector("[data-resend-countdown]");
    const activeLabel = button.querySelector("[data-resend-active]");
    window.clearInterval(button.cooldownTimer);
    const update = () => {
        const seconds = Math.max(0, Math.ceil((until - performance.now()) / 1000));
        button.disabled = seconds > 0;
        button.setAttribute("aria-disabled", String(button.disabled));
        countdown.hidden = seconds === 0;
        activeLabel.hidden = seconds > 0;
        countdown.textContent = `Resend Code in ${seconds}s`;
        if (!seconds) window.clearInterval(button.cooldownTimer);
    };
    update();
    if (until > performance.now()) button.cooldownTimer = window.setInterval(update, 1000);
}

async function busy(button, loadingText, callback) {
    if (button.disabled) return false;
    const isResend = button.matches("[data-resend]");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    if (isResend) button.dataset.loading = "true";
    else button.textContent = loadingText;
    let succeeded = false;
    try {
        await callback();
        succeeded = true;
    } catch (error) {
        if (error.field === "email") showFieldError(newEmailInput, error.message);
        else showMessage(error.message || "Unable to complete this request. Please try again.", true);
    } finally {
        button.removeAttribute("aria-busy");
        if (isResend) {
            delete button.dataset.loading;
            button.disabled = false;
            button.setAttribute("aria-disabled", "false");
        } else {
            button.disabled = false;
            button.textContent = button.dataset.idleText;
        }
    }
    return succeeded;
}

function setStage(nextStage) {
    stage = nextStage;
    if (stage === "new-otp") {
        newOtpForm.insertBefore(message, newOtpForm.querySelector(".email-otp-actions"));
    } else {
        const flow = document.querySelector(".email-change-flow");
        flow.append(message);
    }
    clearMessage();
    document.querySelectorAll("[data-email-stage]").forEach((panel) => {
        panel.hidden = panel.dataset.emailStage !== stage;
    });
    const activeIndex = { "current-send": 1, "current-otp": 2, "new-email": 3, "new-otp": 4, confirm: 5 }[stage];
    document.querySelectorAll("[data-email-step]").forEach((step) => {
        const index = Number(step.dataset.emailStep);
        const complete = index < activeIndex;
        const active = index === activeIndex;
        step.classList.toggle("is-complete", complete);
        step.classList.toggle("is-active", active);
        if (active) step.setAttribute("aria-current", "step");
        else step.removeAttribute("aria-current");
    });
}

function getOtp(form) {
    return Array.from(form.querySelectorAll("[data-otp-digit]"), (input) => input.value).join("");
}

function distributeOtp(inputs, value) {
    if (!/^\d{6}$/.test(value)) return false;
    inputs.forEach((input, index) => {
        input.value = value[index];
        input.setAttribute("aria-invalid", "false");
    });
    inputs.at(-1).focus();
    clearMessage();
    return true;
}

function bindOtpInputs(form) {
    const inputs = Array.from(form.querySelectorAll("[data-otp-digit]"));
    inputs.forEach((input, index) => {
        input.addEventListener("beforeinput", (event) => {
            if (event.inputType.startsWith("insert") && event.data && !/^\d+$/.test(event.data)) {
                event.preventDefault();
                showMessage("Use numbers only in the verification code.", true);
            }
        });
        input.addEventListener("input", () => {
            if (!input.value) {
                input.setAttribute("aria-invalid", "false");
                return;
            }
            if (input.value.length === 6 && distributeOtp(inputs, input.value)) return;
            if (!/^\d$/.test(input.value)) {
                input.value = "";
                input.setAttribute("aria-invalid", "true");
                showMessage("Enter one numeric digit in each box.", true);
                return;
            }
            input.setAttribute("aria-invalid", "false");
            clearMessage();
            inputs[index + 1]?.focus();
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Backspace" && !input.value && index > 0) {
                event.preventDefault();
                inputs[index - 1].focus();
            } else if (event.key === "ArrowLeft" && index > 0) {
                event.preventDefault();
                inputs[index - 1].focus();
            } else if (event.key === "ArrowRight" && index < inputs.length - 1) {
                event.preventDefault();
                inputs[index + 1].focus();
            }
        });
        input.addEventListener("paste", (event) => {
            event.preventDefault();
            const pasted = event.clipboardData?.getData("text")?.trim() || "";
            if (pasted.length === 1 && /^\d$/.test(pasted)) {
                input.value = pasted;
                input.setAttribute("aria-invalid", "false");
                inputs[index + 1]?.focus();
                clearMessage();
            } else if (!distributeOtp(inputs, pasted)) {
                showMessage("Paste a six-digit numeric verification code.", true);
            }
        });
    });
}

function validateOtp(form) {
    const otp = getOtp(form);
    if (/^\d{6}$/.test(otp)) return otp;
    form.querySelectorAll("[data-otp-digit]").forEach((input) => input.setAttribute("aria-invalid", String(!input.value)));
    showMessage("Enter all six digits to continue.", true);
    form.querySelector("[aria-invalid='true']")?.focus();
    return null;
}

function setOtpError(form, error) {
    if (error.status === 400) form.querySelectorAll("[data-otp-digit]").forEach((input) => input.setAttribute("aria-invalid", "true"));
    throw error;
}

setStage(stage);
bindOtpInputs(currentForm);
bindOtpInputs(newOtpForm);
if (stage === "current-otp" && card.dataset.currentResendAt) {
    startCooldown(document.querySelector('[data-resend="current"]'), { resendAvailableAt: card.dataset.currentResendAt, serverTime: card.dataset.serverTime });
}
if (stage === "new-otp" && card.dataset.newResendAt) {
    startCooldown(document.querySelector('[data-resend="new"]'), { resendAvailableAt: card.dataset.newResendAt, serverTime: card.dataset.serverTime });
}

const sendCurrentButton = document.querySelector("[data-send-current]");
sendCurrentButton.dataset.idleText = sendCurrentButton.textContent;
sendCurrentButton.addEventListener("click", () => busy(sendCurrentButton, "Sending…", async () => {
    const result = await post("start");
    document.querySelector("[data-current-email]").textContent = result.email;
    setStage("current-otp");
    startCooldown(document.querySelector('[data-resend="current"]'), result);
    currentForm.querySelector("[data-otp-digit]").focus();
}));

currentForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const otp = validateOtp(currentForm);
    if (!otp) return;
    const button = currentForm.querySelector('button[type="submit"]');
    button.dataset.idleText = button.textContent;
    await busy(button, "Verifying…", async () => {
        try { await post("verify-current", { otp }); }
        catch (error) { setOtpError(currentForm, error); }
        setStage("new-email");
        newEmailForm.elements.email.focus();
    });
});

newEmailForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!validateNewEmail()) { newEmailInput.focus(); return; }
    const button = newEmailForm.querySelector('button[type="submit"]');
    const email = newEmailInput.value;
    button.dataset.idleText = button.textContent;
    await busy(button, "Sending…", async () => {
        const result = await post("send-new", { email });
        proposedEmail = result.email;
        document.querySelector("[data-new-email-display]").textContent = proposedEmail;
        document.querySelector("[data-confirm-email]").textContent = proposedEmail;
        setStage("new-otp");
        startCooldown(document.querySelector('[data-resend="new"]'), result);
        newOtpForm.querySelector("[data-otp-digit]").focus();
    });
});

newOtpForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const otp = validateOtp(newOtpForm);
    if (!otp) return;
    const button = newOtpForm.querySelector('button[type="submit"]');
    button.dataset.idleText = button.textContent;
    await busy(button, "Verifying…", async () => {
        try { await post("verify-new", { email: proposedEmail, otp }); }
        catch (error) { setOtpError(newOtpForm, error); }
        setStage("confirm");
    });
});

document.querySelectorAll("[data-resend]").forEach((button) => button.addEventListener("click", async () => {
    let result;
    let resendState;
    await busy(button, "Sending…", async () => {
        try {
            const resendStage = button.dataset.resend;
            result = await post("resend", { stage: resendStage, ...(resendStage === "new" ? { email: proposedEmail } : {}) });
        } catch (error) {
            if (error.resendState?.resendAvailableAt) resendState = error.resendState;
            throw error;
        }
    });
    if (result) startCooldown(button, result);
    else if (resendState) startCooldown(button, resendState);
}));

const confirmButton = document.querySelector("[data-confirm-email-button]");
confirmButton.dataset.idleText = confirmButton.textContent;
confirmButton.addEventListener("click", () => busy(confirmButton, "Confirming…", async () => {
    const result = await post("confirm");
    showMessage(result.message, false);
    window.setTimeout(() => window.location.assign(result.redirect), 600);
}));

document.querySelector("[data-email-back]").addEventListener("click", (event) => {
    event.preventDefault();
    const trigger = event.currentTarget;
    const proposed = newEmailForm.elements.email.value.trim() || proposedEmail;
    const hasCode = Boolean(getOtp(currentForm) || getOtp(newOtpForm));
    const hasActiveOperation = stage !== "current-send";
    const target = new URL(event.currentTarget.href, window.location.origin);
    target.searchParams.set("resumeEmailChange", "1");
    if (proposed) target.searchParams.set("pendingEmail", proposed);
    const navigate = () => window.location.assign(target.toString());
    if (!proposed && !hasCode && !hasActiveOperation) { navigate(); return; }
    const overlay = document.createElement("div");
    overlay.className = "profile-discard-overlay";
    overlay.innerHTML = '<section class="profile-discard-dialog" role="dialog" aria-modal="true" aria-labelledby="email-leave-title" aria-describedby="email-leave-message" tabindex="-1"><h2 id="email-leave-title">Discard email verification?</h2><p id="email-leave-message">Your email won\'t change unless you finish verification. You can return to verification later, but any OTP digits entered here will need to be entered again.</p><div class="profile-discard-actions"><button type="button" data-email-stay>Stay</button><button type="button" data-email-leave>Discard</button></div></section>';
    document.body.append(overlay);
    const stay = overlay.querySelector("[data-email-stay]");
    const leave = overlay.querySelector("[data-email-leave]");
    const close = () => { overlay.remove(); trigger.focus(); };
    stay.addEventListener("click", close);
    overlay.addEventListener("keydown", (keyEvent) => {
        if (keyEvent.key === "Escape") { keyEvent.preventDefault(); close(); return; }
        if (keyEvent.key !== "Tab") return;
        if (keyEvent.shiftKey && document.activeElement === stay) { keyEvent.preventDefault(); leave.focus(); }
        else if (!keyEvent.shiftKey && document.activeElement === leave) { keyEvent.preventDefault(); stay.focus(); }
    });
    leave.addEventListener("click", async () => {
        leave.disabled = true;
        try {
            await post("cancel");
            navigate();
        } catch (error) {
            close();
            showMessage(error.message || "Unable to cancel this email change. Please try again.", true);
        }
    });
    stay.focus();
});
