const transferKey = "quizzo-recovery-email";
const inputs = Array.from(document.querySelectorAll(".otp-digit"));
const form = document.getElementById("verify-code-form");
const error = document.getElementById("otp-code-error");
const emailDisplay = document.getElementById("recovery-email-display");
const resendButton = document.querySelector(".resend-code-button");
const backLink = document.querySelector(".verify-back-button");
const recoveryPage = document.querySelector("[data-reset-context]");
const profileContext = recoveryPage?.dataset.resetContext === "profile";

let recoveryEmail = "";
let resending = false;
let resendAvailableAtMs = 0;
let resendTimer;
try {
    recoveryEmail = profileContext
        ? (recoveryPage.dataset.recoveryEmail || "").trim().toLowerCase()
        : sessionStorage.getItem(transferKey) || "";
    if (recoveryEmail && emailDisplay) emailDisplay.textContent = recoveryEmail;
} catch {
    // The verification form can still report a missing request context.
}

async function cancelRecoveryFlow() {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 1200);
    try {
        await fetch("/verify-code/cancel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: recoveryEmail }),
            keepalive: true,
            signal: controller.signal,
        });
    } catch {
        // Backend expiration remains the fallback if navigation interrupts cancellation.
    } finally {
        window.clearTimeout(timeout);
    }
}

backLink?.addEventListener("click", async (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    await cancelRecoveryFlow();
    window.location.assign(backLink.href);
});

history.replaceState({ ...(history.state || {}), quizzoOtpPage: true }, "", location.href);
window.addEventListener("popstate", () => {
    const payload = new Blob([JSON.stringify({ email: recoveryEmail })], { type: "application/json" });
    if (!navigator.sendBeacon("/verify-code/cancel", payload)) {
        fetch("/verify-code/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: recoveryEmail }), keepalive: true }).catch(() => {});
    }
});

function showError(message) {
    if (error) { error.classList.remove("is-success"); error.textContent = message; error.hidden = false; }
    inputs.forEach((input) => input.setAttribute("aria-invalid", "true"));
}
function clearError() {
    if (error) { error.classList.remove("is-success"); error.textContent = ""; error.hidden = true; }
    inputs.forEach((input) => input.removeAttribute("aria-invalid"));
}
function updateFilledState(input) { input.classList.toggle("is-filled", input.value.length === 1); }
function distributeCode(code) {
    if (!/^\d{6}$/.test(code)) { showError("Enter a complete 6-digit numeric code."); return false; }
    code.split("").forEach((digit, index) => { inputs[index].value = digit; updateFilledState(inputs[index]); });
    clearError();
    inputs.at(-1)?.focus();
    return true;
}

inputs.forEach((input, index) => {
    input.addEventListener("beforeinput", (event) => {
        if (event.inputType.startsWith("insert") && event.data && !/^\d+$/.test(event.data)) {
            event.preventDefault(); showError("Use numbers only in the verification code.");
        }
    });
    input.addEventListener("input", () => {
        if (input.value.length > 1) { if (!distributeCode(input.value)) input.value = ""; return; }
        if (input.value && !/^\d$/.test(input.value)) { input.value = ""; updateFilledState(input); showError("Use numbers only in the verification code."); return; }
        updateFilledState(input);
        if (input.value) { clearError(); if (index < inputs.length - 1) inputs[index + 1].focus(); }
        else clearError();
    });
    input.addEventListener("keydown", (event) => {
        if (event.key === "Backspace") {
            if (input.value) { event.preventDefault(); input.value = ""; updateFilledState(input); clearError(); }
            else if (index > 0) { event.preventDefault(); inputs[index - 1].value = ""; updateFilledState(inputs[index - 1]); inputs[index - 1].focus(); clearError(); }
        } else if (event.key === "ArrowLeft" && index > 0) inputs[index - 1].focus();
        else if (event.key === "ArrowRight" && index < inputs.length - 1) inputs[index + 1].focus();
    });
    input.addEventListener("paste", (event) => { event.preventDefault(); distributeCode(event.clipboardData?.getData("text")?.trim() || ""); });
});

form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const code = inputs.map((input) => input.value).join("");
    if (!recoveryEmail) return showError("Start a password recovery request first.");
    if (!/^\d{6}$/.test(code)) { showError("Enter all 6 digits to continue."); inputs.find((input) => !input.value)?.focus(); return; }
    const button = document.getElementById("verify-code-button");
    if (button) button.disabled = true;
    try {
        const response = await fetch("/verify-code", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ email: recoveryEmail, otp: code }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || "Unable to verify this code.");
        window.location.assign(result.redirect);
    } catch (requestError) { showError(requestError.message || "Unable to verify your code. Please try again."); }
    finally { if (button) button.disabled = false; }
});

function renderResendTimer() {
    window.clearTimeout(resendTimer);
    const seconds = Math.max(0, Math.ceil((resendAvailableAtMs - performance.now()) / 1000));
    const countdown = resendButton?.querySelector("[data-resend-countdown]");
    if (countdown) countdown.textContent = String(seconds);
    if (resendButton) {
        resendButton.disabled = resending || seconds > 0;
        if (!resending && seconds === 0) resendButton.innerHTML = "Resend code";
    }
    if (seconds > 0) resendTimer = window.setTimeout(renderResendTimer, Math.min(1000, seconds * 1000));
}
async function refreshOtpState() {
    const startedAt = performance.now();
    try {
        const response = await fetch(`/verify-code/status?email=${encodeURIComponent(recoveryEmail)}`, { headers: { Accept: "application/json" }, cache: "no-store" });
        const result = await response.json();
        if (!response.ok || !result.success || !result.state) throw new Error("Unable to load verification status.");
        const state = result.state;
        const responseTransitMs = Math.max(0, (performance.now() - startedAt - (state.serverProcessingMs || 0)) / 2);
        const remainingMs = state.resendAvailableAt ? Date.parse(state.resendAvailableAt) - Date.parse(state.serverTime) - responseTransitMs : 0;
        resendAvailableAtMs = performance.now() + Math.max(0, remainingMs);
        if (!state.active && error) { error.textContent = "Your code has expired. Request a new code to continue."; error.hidden = false; }
        renderResendTimer();
    } catch {
        resendAvailableAtMs = performance.now();
        if (resendButton) resendButton.disabled = true;
        window.setTimeout(refreshOtpState, 3000);
    }
}

resendButton?.addEventListener("click", async () => {
    if (!recoveryEmail) return showError("Start a password recovery request first.");
    if (resending || resendButton.disabled) return;
    resending = true;
    resendButton.textContent = "Sending...";
    resendButton.disabled = true;
    const requestStartedAt = performance.now();
    try {
        const response = await fetch("/verify-code/resend", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ email: recoveryEmail }) });
        const result = await response.json();
        if (!response.ok || !result.success) {
            if (result.resendAvailableAt) await refreshOtpState();
            throw new Error(result.message || "Unable to resend a code.");
        }
        const responseTransitMs = Math.max(0, (performance.now() - requestStartedAt - (result.serverProcessingMs || 0)) / 2);
        resendAvailableAtMs = performance.now() + Math.max(0, Date.parse(result.resendAvailableAt) - Date.parse(result.serverTime) - responseTransitMs);
        clearError();
        if (error) { error.textContent = "A new verification code has been sent."; error.classList.add("is-success"); error.hidden = false; }
    } catch (requestError) { showError(requestError.message || "Unable to resend a code. Please try again."); }
    finally { resending = false; resendButton.innerHTML = 'Resend in <span data-resend-countdown>45</span>s'; renderResendTimer(); }
});

requestAnimationFrame(() => inputs[0]?.focus());
if (recoveryEmail) refreshOtpState();
