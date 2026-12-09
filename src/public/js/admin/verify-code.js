const transferKey = "quizzo-admin-recovery-email";
const form = document.getElementById("admin-verify-form");
const error = document.getElementById("admin-otp-error");
const resendButton = document.querySelector(".resend-label");

if (form) {
    let email = "";
    let resending = false;
    let resendAvailableAtMs = 0;
    let resendTimer;
    let statusRetryTimer;
    try { email = sessionStorage.getItem(transferKey) || ""; } catch {}
    const emailDisplay = document.querySelector("[data-recovery-email]");
    if (emailDisplay && email) emailDisplay.textContent = email;
    const digits = [...form.querySelectorAll(".otp-digit")];

    const showError = (message) => {
        if (error) { error.classList.remove("is-success"); error.textContent = message; error.hidden = false; }
        digits.forEach((input) => input.setAttribute("aria-invalid", "true"));
    };
    const clearError = () => {
        if (error) { error.classList.remove("is-success"); error.textContent = ""; error.hidden = true; }
        digits.forEach((input) => input.removeAttribute("aria-invalid"));
    };
    const updateFilledState = (input) => input.classList.toggle("is-filled", input.value.length === 1);
    const distributeCode = (code) => {
        if (!/^\d{6}$/.test(code)) { showError("Enter a complete 6-digit numeric code."); return false; }
        code.split("").forEach((digit, index) => { digits[index].value = digit; updateFilledState(digits[index]); });
        clearError();
        digits.at(-1)?.focus();
        return true;
    };

    if (!email) showError("Enter your email address to start account recovery.");
    digits.forEach((input, index) => {
        input.addEventListener("beforeinput", (event) => {
            if (event.inputType.startsWith("insert") && event.data && !/^\d+$/.test(event.data)) {
                event.preventDefault(); showError("Use numbers only in the verification code.");
            }
        });
        input.addEventListener("input", () => {
            if (input.value.length > 1) { if (!distributeCode(input.value)) { input.value = ""; updateFilledState(input); } return; }
            if (input.value && !/^\d$/.test(input.value)) { input.value = ""; updateFilledState(input); showError("Use numbers only in the verification code."); return; }
            updateFilledState(input);
            if (input.value) { clearError(); if (index < digits.length - 1) digits[index + 1].focus(); }
            else clearError();
        });
        input.addEventListener("keydown", (event) => {
            if (event.key === "Backspace") {
                if (input.value) { event.preventDefault(); input.value = ""; updateFilledState(input); clearError(); }
                else if (index > 0) { event.preventDefault(); digits[index - 1].value = ""; updateFilledState(digits[index - 1]); digits[index - 1].focus(); clearError(); }
            } else if (event.key === "ArrowLeft" && index > 0) digits[index - 1].focus();
            else if (event.key === "ArrowRight" && index < digits.length - 1) digits[index + 1].focus();
        });
        input.addEventListener("paste", (event) => { event.preventDefault(); distributeCode(event.clipboardData?.getData("text")?.trim() || ""); });
    });

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const otp = digits.map((input) => input.value).join("");
        if (!email) return showError("Start a password recovery request first.");
        if (!/^\d{6}$/.test(otp)) { showError("Enter all 6 digits to continue."); digits.find((input) => !input.value)?.focus(); return; }
        const button = form.querySelector('[type="submit"]');
        if (button) button.disabled = true;
        try {
            const response = await fetch("/admin/verify-code", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ email, otp }) });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.message || "Unable to verify code.");
            window.location.assign(result.redirect);
        } catch (requestError) { showError(requestError.message || "Unable to verify your code. Please try again."); }
        finally { if (button) button.disabled = false; }
    });

    const renderResendTimer = () => {
        window.clearTimeout(resendTimer);
        const seconds = Math.max(0, Math.ceil((resendAvailableAtMs - performance.now()) / 1000));
        const countdown = resendButton?.querySelector("[data-resend-countdown]");
        if (countdown) countdown.textContent = String(seconds);
        if (resendButton) {
            resendButton.disabled = resending || seconds > 0 || !email;
            resendButton.setAttribute("aria-disabled", String(resendButton.disabled));
            if (!resending && seconds === 0) resendButton.textContent = "Resend code";
            else if (!resending) resendButton.innerHTML = 'Resend in <span data-resend-countdown>' + seconds + '</span>s';
        }
        if (seconds > 0) resendTimer = window.setTimeout(renderResendTimer, Math.min(1000, seconds * 1000));
    };
    const refreshOtpState = async () => {
        window.clearTimeout(statusRetryTimer);
        const startedAt = performance.now();
        try {
            const response = await fetch(`/admin/verify-code/status?email=${encodeURIComponent(email)}`, { headers: { Accept: "application/json" }, cache: "no-store", credentials: "same-origin" });
            const result = await response.json();
            if (!response.ok || !result.success || !result.state) throw new Error("Unable to load verification status.");
            const state = result.state;
            const transitMs = Math.max(0, (performance.now() - startedAt - (state.serverProcessingMs || 0)) / 2);
            const remainingMs = state.resendAvailableAt ? Date.parse(state.resendAvailableAt) - Date.parse(state.serverTime) - transitMs : 0;
            resendAvailableAtMs = performance.now() + Math.max(0, remainingMs);
            if (!state.active && error) { error.textContent = "Your code has expired. Request a new code to continue."; error.hidden = false; }
            renderResendTimer();
        } catch {
            resendAvailableAtMs = performance.now();
            if (resendButton) resendButton.disabled = true;
            statusRetryTimer = window.setTimeout(refreshOtpState, 3000);
        }
    };
    resendButton?.addEventListener("click", async () => {
        if (!email) return showError("Start a password recovery request first.");
        if (resending || resendButton.disabled) return;
        resending = true;
        resendButton.textContent = "Sending...";
        resendButton.disabled = true;
        const startedAt = performance.now();
        try {
            const response = await fetch("/admin/verify-code/resend", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ email }) });
            const result = await response.json();
            if (!response.ok || !result.success) {
                if (result.resendAvailableAt) await refreshOtpState();
                throw new Error(result.message || "Unable to resend code.");
            }
            const transitMs = Math.max(0, (performance.now() - startedAt - (result.serverProcessingMs || 0)) / 2);
            resendAvailableAtMs = performance.now() + Math.max(0, Date.parse(result.resendAvailableAt) - Date.parse(result.serverTime) - transitMs);
            clearError();
            if (error) { error.textContent = result.message || "A new verification code has been sent."; error.classList.add("is-success"); error.hidden = false; }
        } catch (requestError) { showError(requestError.message || "Unable to resend a code. Please try again."); }
        finally { resending = false; resendButton.innerHTML = 'Resend in <span data-resend-countdown>45</span>s'; renderResendTimer(); }
    });
    window.addEventListener("pagehide", () => { window.clearTimeout(resendTimer); window.clearTimeout(statusRetryTimer); });
    requestAnimationFrame(() => digits[0]?.focus());
    if (email) refreshOtpState();
}
