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

const emailInput = document.getElementById("profile-email");
const emailAction = document.querySelector("[data-email-action]");
const savedEmail = emailInput?.dataset.savedEmail?.trim().toLowerCase() || "";
function updateEmailAction() {
    if (!emailInput || !emailAction) return;
    const changed = emailInput.value.trim().toLowerCase() !== savedEmail;
    emailAction.classList.toggle("is-verify", changed);
    emailAction.innerHTML = changed ? "Verify" : '<i data-lucide="pencil" aria-hidden="true"></i>';
    emailAction.setAttribute("aria-label", changed ? "Verify new email address" : "Change email");
    emailAction.title = changed ? "Verify new email" : "Change email";
    window.lucide?.createIcons();
}
emailInput?.addEventListener("input", updateEmailAction);
updateEmailAction();
emailAction?.addEventListener("click", () => {
    const name = profileForm?.elements.namedItem("name");
    if (name && name.value.trim() !== name.dataset.savedName?.trim() && !window.confirm("Continue to email verification? Your unsaved name will not be saved.")) return;
    const proposed = emailInput?.value.trim().toLowerCase() || "";
    const resume = emailInput?.dataset.resumeEmailChange === "true" && (!proposed || proposed === emailInput.dataset.resumeEmail?.trim().toLowerCase());
    const params = new URLSearchParams();
    if (proposed && proposed !== savedEmail) params.set("email", proposed);
    if (resume) params.set("resume", "1");
    const query = params.toString();
    const target = `/profile/change-email${query ? `?${query}` : ""}`;
    window.location.assign(target);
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
        if (selector === "[data-password-form]") submitPasswordChange(form, message);
    });
}

wireForm("[data-profile-form]", (form) => {
    const name = form.elements.namedItem("name").value.trim().replace(/ +/g, " ");
    return setFieldError(form, "name", /^[A-Za-z]{3,50}(?: [A-Za-z]+)*$/.test(name) ? "" : "Use 3–50 English letters, with single spaces between words.");
});

async function submitProfile(form, message) {
    const emailNeedsVerification = emailInput && emailInput.value.trim().toLowerCase() !== savedEmail;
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
        const successMessage = emailNeedsVerification
            ? "Profile saved. Verify your proposed email address before it can be changed."
            : result.message || "Profile updated successfully.";
        showProfileSuccess(successMessage);
        if (message && emailNeedsVerification) message.textContent = "Your name was saved. Your email is unchanged until you complete verification; your proposed address is still here.";
        const nameValue = document.querySelector(".profile-fields dd");
        if (nameValue) nameValue.textContent = result.user.name;
        form.elements.namedItem("name").dataset.savedName = result.user.name;
    } catch {
        if (message) message.textContent = "Unable to update your profile. Check your connection and try again.";
    } finally {
        if (button) { button.disabled = false; button.innerHTML = original; window.lucide?.createIcons(); }
    }
}

const profileForm = document.querySelector("[data-profile-form]");
const passwordForm = document.querySelector("[data-password-form]");
const profileIsDirty = () => Boolean(profileForm && (
    profileForm.elements.namedItem("name").value.trim() !== profileForm.elements.namedItem("name").dataset.savedName?.trim() ||
    (emailInput && emailInput.value.trim().toLowerCase() !== savedEmail)
));
const passwordIsDirty = () => Boolean(passwordForm && ["currentPassword", "newPassword", "confirmPassword"].some((name) => passwordForm.elements.namedItem(name).value));
document.querySelectorAll("[data-confirm-unsaved]").forEach((link) => link.addEventListener("click", (event) => {
    if ((profileIsDirty() || passwordIsDirty()) && !window.confirm("Leave this page? Unsaved account changes will be discarded.")) event.preventDefault();
}));

async function submitPasswordChange(form, message) {
    const button = form.querySelector('button[type="submit"]');
    const original = button?.innerHTML;
    if (button) { button.disabled = true; button.textContent = "Updating…"; }
    if (message) message.textContent = "Updating your password…";
    try {
        const response = await fetch("/profile/change-password", {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
                currentPassword: form.elements.namedItem("currentPassword").value,
                newPassword: form.elements.namedItem("newPassword").value,
                confirmPassword: form.elements.namedItem("confirmPassword").value,
            }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            if (result.field) setFieldError(form, result.field, result.message || "Check this field.");
            if (message) message.textContent = result.message || "Unable to update your password.";
            return;
        }
        form.reset();
        showProfileSuccess(result.message || "Your password has been updated.");
        if (message) message.textContent = result.message;
    } catch {
        if (message) message.textContent = "Unable to update your password. Check your connection and try again.";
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
