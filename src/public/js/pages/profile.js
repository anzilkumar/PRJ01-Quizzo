const copyButton = document.querySelector("[data-copy-code]");
copyButton?.addEventListener("click", async () => {
    const code = document.getElementById("referral-code")?.textContent?.trim() || "";
    if (!code || code === "—") return;

    let copied = false;
    try {
        await navigator.clipboard.writeText(code);
        copied = true;
    } catch {
        const helper = document.createElement("textarea");
        helper.value = code;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.append(helper);
        helper.select();
        copied = document.execCommand("copy");
        helper.remove();
    }

    copyButton.setAttribute("aria-label", copied ? "Referral code copied" : `Copy referral code ${code}`);
    copyButton.title = copied ? "Copied" : "Select and copy the referral code";
    if (copied) {
        copyButton.dataset.originalText ||= copyButton.textContent.trim();
        copyButton.lastChild.textContent = "Copied";
        window.setTimeout(() => {
            copyButton.lastChild.textContent = "Copy Code";
            copyButton.setAttribute("aria-label", "Copy referral code");
            copyButton.title = "Copy Code";
        }, 1600);
    }
});

document.querySelectorAll("[data-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
        const input = button.closest(".password-input-wrap")?.querySelector("input");
        if (!input) return;
        const visible = input.type === "password";
        input.type = visible ? "text" : "password";
        button.setAttribute("aria-label", `${visible ? "Hide" : "Show"} ${input.name.replace(/([A-Z])/g, " $1").toLowerCase()}`);
        button.innerHTML = `<i data-lucide="${visible ? "eye-off" : "eye"}"></i>`;
        window.lucide?.createIcons();
    });
});

document.querySelector("[data-focus-email]")?.addEventListener("click", () => {
    document.getElementById("profile-email")?.focus();
});

function setFieldError(form, name, message) {
    const input = form.elements.namedItem(name);
    const error = form.querySelector(`[data-error-for="${name}"]`);
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
    if (error) { error.textContent = message; error.hidden = !message; }
    return !message;
}

function wireForm(selector, validate) {
    const form = document.querySelector(selector);
    if (!form) return;
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!validate(form)) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
        const message = form.querySelector("[data-form-message]");
        if (message) message.textContent = "";
        if (selector === "[data-profile-form]") submitProfile(form, message);
    });
}

wireForm("[data-profile-form]", (form) => {
    const name = form.elements.namedItem("name").value.trim().replace(/ +/g, " ");
    return setFieldError(form, "name", /^[A-Za-z]{3,50}(?: [A-Za-z]+)*$/.test(name) ? "" : "Use 3–50 English letters, with single spaces between words.");
});

async function submitProfile(form, message) {
    const button = form.querySelector('button[type="submit"]') || document.querySelector(`button[form="${form.id}"][type="submit"]`);
    const original = button?.innerHTML;
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    if (message) message.textContent = "Saving your profile…";
    try {
        const response = await fetch("/profile/edit", {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ name: form.elements.namedItem("name").value }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            setFieldError(form, "name", result.errors?.name || "");
            if (message) message.textContent = result.message || "Unable to update your profile.";
            return;
        }
        showProfileSuccess(result.message || "Profile updated successfully.");
        const nameValue = document.querySelector(".profile-fields dd");
        if (nameValue) nameValue.textContent = result.user.name;
    } catch {
        if (message) message.textContent = "Unable to update your profile. Check your connection and try again.";
    } finally {
        if (button) { button.disabled = false; button.innerHTML = original; window.lucide?.createIcons(); }
    }
}

let profileToastTimer;
function showProfileSuccess(text) {
    const toast = document.querySelector("[data-profile-success]");
    const label = toast?.querySelector("span");
    if (!toast || !label) return;
    window.clearTimeout(profileToastTimer);
    label.textContent = text;
    toast.hidden = false;
    profileToastTimer = window.setTimeout(() => { toast.hidden = true; }, 3500);
}

wireForm("[data-password-form]", (form) => {
    const current = form.elements.namedItem("currentPassword").value;
    const next = form.elements.namedItem("newPassword").value;
    const confirm = form.elements.namedItem("confirmPassword").value;
    const currentValid = setFieldError(form, "currentPassword", current ? "" : "Enter your current password.");
    const nextValid = setFieldError(form, "newPassword", !next ? "Enter a new password." : next.length < 8 ? "Password must be at least 8 characters." : "");
    const confirmValid = setFieldError(form, "confirmPassword", !confirm ? "Confirm your new password." : confirm !== next ? "Passwords do not match." : "");
    return currentValid && nextValid && confirmValid;
});
