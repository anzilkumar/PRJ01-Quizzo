const emailStorageKey = "quizzo-verification-email";
const emailDisplay = document.getElementById("verification-email-display");
const inputs = Array.from(document.querySelectorAll(".otp-digit"));
const form = document.getElementById("verify-email-form");
const button = document.getElementById("verify-email-button");
const buttonLabel = button?.querySelector("[data-button-label]");
const message = document.getElementById("verification-message");
const resendButton = document.querySelector(".resend-code-button");
const backLink = document.querySelector(".verify-back-button");
const defaultButtonLabel = buttonLabel?.textContent?.trim() || "VERIFY EMAIL";

let verificationEmail = "";
let submitting = false;
let resending = false;
let resendAvailableAtMs = 0;
let resendTimer;

try {
    verificationEmail =
        sessionStorage.getItem(emailStorageKey)?.trim().toLowerCase() || "";
} catch {
    // Treat unavailable browser storage like a missing signup email.
}

if (!verificationEmail) {
    window.location.replace("/signup");
} else if (emailDisplay) {
    emailDisplay.textContent = verificationEmail;
}

async function cancelVerificationFlow() {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 1200);
    try {
        await fetch("/verify-email/cancel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: verificationEmail }),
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
    await cancelVerificationFlow();
    window.location.assign(backLink.href);
});

history.replaceState({ ...(history.state || {}), quizzoOtpPage: true }, "", location.href);
window.addEventListener("popstate", () => {
    const payload = new Blob([JSON.stringify({ email: verificationEmail })], { type: "application/json" });
    if (!navigator.sendBeacon("/verify-email/cancel", payload)) {
        fetch("/verify-email/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: verificationEmail }), keepalive: true }).catch(() => {});
    }
});

function renderResendTimer() {
    window.clearTimeout(resendTimer);
    const seconds = Math.max(0, Math.ceil((resendAvailableAtMs - performance.now()) / 1000));
    const countdown = resendButton?.querySelector("[data-resend-countdown]");
    if (countdown) countdown.textContent = String(seconds);
    if (resendButton) {
        resendButton.disabled = resending || seconds > 0;
        resendButton.setAttribute("aria-disabled", String(resendButton.disabled));
        if (!resending && seconds === 0) resendButton.innerHTML = "Resend code";
    }
    if (seconds > 0) resendTimer = window.setTimeout(renderResendTimer, Math.min(1000, seconds * 1000));
}

async function refreshOtpState() {
    const startedAt = performance.now();
    try {
        const response = await fetch(`/verify-email/status?email=${encodeURIComponent(verificationEmail)}`, { headers: { Accept: "application/json" }, cache: "no-store" });
        const result = await response.json();
        if (!response.ok || !result.success || !result.state) throw new Error("Unable to load verification status.");
        const state = result.state;
        const responseTransitMs = Math.max(0, (performance.now() - startedAt - (state.serverProcessingMs || 0)) / 2);
        const remainingMs = state.resendAvailableAt ? Date.parse(state.resendAvailableAt) - Date.parse(state.serverTime) - responseTransitMs : 0;
        resendAvailableAtMs = performance.now() + Math.max(0, remainingMs);
        if (!state.active) showMessage("Your code has expired. Request a new code to continue.");
        renderResendTimer();
    } catch {
        resendAvailableAtMs = performance.now();
        if (resendButton) resendButton.disabled = true;
        window.setTimeout(refreshOtpState, 3000);
    }
}

resendButton?.addEventListener("click", async () => {
    if (resending || resendButton.disabled) return;
    resending = true;
    resendButton.textContent = "Sending...";
    resendButton.disabled = true;
    clearMessage();
    const requestStartedAt = performance.now();
    try {
        const response = await fetch("/verify-email/resend", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ email: verificationEmail }) });
        const result = await response.json();
        if (!response.ok || !result.success) {
            if (result.resendAvailableAt) await refreshOtpState();
            throw new Error(result.message || "Unable to resend a code.");
        }
        const responseTransitMs = Math.max(0, (performance.now() - requestStartedAt - (result.serverProcessingMs || 0)) / 2);
        resendAvailableAtMs = performance.now() + Math.max(0, Date.parse(result.resendAvailableAt) - Date.parse(result.serverTime) - responseTransitMs);
        showMessage("A new verification code has been sent.", "success");
    } catch (error) {
        showMessage(error.message || "Unable to resend a code. Please try again.");
    } finally {
        resending = false;
        resendButton.innerHTML = 'Resend in <span data-resend-countdown>45</span>s';
        renderResendTimer();
    }
});

function showMessage(text, type = "error") {
    if (!message) return;

    message.textContent = text;
    message.classList.toggle("is-error", type === "error");
    message.classList.toggle("is-success", type === "success");
    message.hidden = false;
    message.setAttribute("role", type === "error" ? "alert" : "status");
}

function clearMessage() {
    if (!message) return;

    message.textContent = "";
    message.classList.remove("is-error", "is-success");
    message.hidden = true;
    message.setAttribute("role", "status");
}

function updateFilledState(input) {
    input.classList.toggle("is-filled", input.value.length === 1);
}

function distributeCode(code) {
    if (!/^\d{6}$/.test(code)) {
        showMessage("Enter a complete six-digit numeric code.");
        return false;
    }

    code.split("").forEach((digit, index) => {
        inputs[index].value = digit;
        updateFilledState(inputs[index]);
    });
    clearMessage();
    inputs[inputs.length - 1]?.focus();
    return true;
}

inputs.forEach((input, index) => {
    input.addEventListener("beforeinput", (event) => {
        if (
            event.inputType.startsWith("insert") &&
            event.data &&
            !/^\d+$/.test(event.data)
        ) {
            event.preventDefault();
            showMessage("Use numbers only in the verification code.");
        }
    });

    input.addEventListener("input", () => {
        const value = input.value;
        if (value.length === 6 && distributeCode(value)) return;

        if (value.length > 1 || (value && !/^\d$/.test(value))) {
            input.value = "";
            updateFilledState(input);
            showMessage("Use numbers only and enter a six-digit code.");
            return;
        }

        updateFilledState(input);
        if (input.value) {
            clearMessage();
            if (index < inputs.length - 1) inputs[index + 1].focus();
        } else {
            clearMessage();
        }
    });

    input.addEventListener("keydown", (event) => {
        if (event.key === "Backspace") {
            if (input.value) {
                event.preventDefault();
                input.value = "";
                updateFilledState(input);
                clearMessage();
            } else if (index > 0) {
                event.preventDefault();
                inputs[index - 1].value = "";
                updateFilledState(inputs[index - 1]);
                inputs[index - 1].focus();
                clearMessage();
            }
        } else if (event.key === "ArrowLeft" && index > 0) {
            inputs[index - 1].focus();
        } else if (event.key === "ArrowRight" && index < inputs.length - 1) {
            inputs[index + 1].focus();
        }
    });

    input.addEventListener("paste", (event) => {
        event.preventDefault();
        const pastedCode = event.clipboardData?.getData("text")?.trim() || "";
        distributeCode(pastedCode);
    });
});

form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;

    const otp = inputs.map((input) => input.value).join("");
    if (!/^\d{6}$/.test(otp)) {
        showMessage("Enter all six digits to continue.");
        inputs.find((input) => !input.value)?.focus();
        return;
    }

    submitting = true;
    if (button) {
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
    }
    if (buttonLabel) buttonLabel.textContent = "VERIFYING...";
    clearMessage();

    let verificationSucceeded = false;

    try {
        const response = await fetch("/verify-email", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: verificationEmail, otp }),
        });

        let result;
        try {
            result = await response.json();
        } catch {
            throw new Error("The server returned an unexpected response. Please try again.");
        }

        if (!response.ok || result?.success !== true) {
            const safeMessage =
                response.status >= 500
                    ? "Unable to verify your email right now. Please try again."
                    : typeof result?.message === "string" && result.message.trim()
                      ? result.message
                      : "We couldn't verify that code. Please check it and try again.";
            showMessage(safeMessage);
            return;
        }

        showMessage(result.message || "Email verified successfully.", "success");
        verificationSucceeded = true;
        try {
            sessionStorage.removeItem(emailStorageKey);
        } catch {
            // The verification succeeded; navigation should still continue.
        }
        window.setTimeout(() => window.location.replace("/home"), 700);
    } catch (error) {
        showMessage(
            error instanceof TypeError
                ? "We couldn't connect to Quizzo. Check your connection and try again."
                : error.message || "Unable to verify your email. Please try again.",
        );
    } finally {
        if (!verificationSucceeded) {
            submitting = false;
            if (button) {
                button.disabled = false;
                button.removeAttribute("aria-busy");
            }
            if (buttonLabel) buttonLabel.textContent = defaultButtonLabel;
        }
    }
});

requestAnimationFrame(() => inputs[0]?.focus());
refreshOtpState();
