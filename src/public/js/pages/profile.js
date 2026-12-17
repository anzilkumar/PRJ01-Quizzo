import { normalizeName, validateFullName, validateSignupPassword, validatePasswordConfirmation } from "../utils/validators.js";
import { bindFieldValidation, bindPasswordVisibility } from "../utils/formValidation.js";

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
    const input = button.closest(".password-input-wrap")?.querySelector("input");
    bindPasswordVisibility(button, input);
});

const emailInput = document.getElementById("profile-email");
const emailAction = document.querySelector("[data-email-action]");
const savedEmail = emailInput?.dataset.savedEmail?.trim().toLowerCase() || "";
const profileForm = document.querySelector("[data-profile-form]");
const saveButton = document.querySelector('.edit-profile-save[form="edit-profile-form"]');
const saveStatus = document.querySelector("[data-save-status]");
const normalizeProfileValue = (field) => field.type === "checkbox" ? field.checked : field.value.trim().replace(/ +/g, " ");
const persistedFields = profileForm ? [...profileForm.querySelectorAll("[data-profile-persisted]")] : [];
const profileNameField = profileForm?.elements.namedItem("name");
const validateProfileName = profileNameField
    ? bindFieldValidation(profileNameField, validateFullName, { normalize: normalizeName })
    : null;
const profileIsDirty = () => persistedFields.some((field) => normalizeProfileValue(field) !== (field.dataset.savedValue || "").trim().replace(/ +/g, " "));
let saveInProgress = false;
let saveStatusTimer;
function updateSaveState() {
    const dirty = profileIsDirty();
    if (saveButton) saveButton.disabled = saveInProgress || !dirty || profileNameField?.getAttribute("aria-invalid") === "true";
    if (dirty && saveStatus) saveStatus.textContent = "";
    if (!dirty && historyGuard) {
        allowBrowserNavigation = true;
        historyGuard = false;
        history.back();
    }
}
persistedFields.forEach((field) => ["input", "change"].forEach((type) => field.addEventListener(type, updateSaveState)));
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
    const proposed = emailInput?.value.trim().toLowerCase() || "";
    const resume = emailInput?.dataset.resumeEmailChange === "true" && (!proposed || proposed === emailInput.dataset.resumeEmail?.trim().toLowerCase());
    const params = new URLSearchParams();
    if (proposed && proposed !== savedEmail) params.set("email", proposed);
    if (resume) params.set("resume", "1");
    const query = params.toString();
    const target = `/profile/change-email${query ? `?${query}` : ""}`;
    requestProfileNavigation(() => window.location.assign(target));
});

let pendingNavigation = null;
let lastNavigationFocus = null;
const unsavedDialog = profileForm ? (() => {
    const dialog = document.createElement("div");
    dialog.className = "profile-discard-overlay";
    dialog.hidden = true;
    dialog.innerHTML = '<section class="profile-discard-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-discard-title" aria-describedby="profile-discard-message" tabindex="-1"><h2 id="profile-discard-title">Unsaved Changes</h2><p id="profile-discard-message">Are you sure you want to leave this page? Your changes will be discarded.</p><div class="profile-discard-actions"><button type="button" data-discard-stay>Stay</button><button type="button" data-discard-leave>Discard</button></div></section>';
    document.body.append(dialog);
    const close = () => { dialog.hidden = true; pendingNavigation = null; lastNavigationFocus?.focus(); };
    dialog.querySelector("[data-discard-stay]").addEventListener("click", close);
    dialog.querySelector("[data-discard-leave]").addEventListener("click", () => {
        const navigate = pendingNavigation;
        dialog.hidden = true;
        pendingNavigation = null;
        if (navigate) navigate();
    });
    dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
    dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { event.preventDefault(); close(); return; }
        if (event.key !== "Tab") return;
        const controls = [...dialog.querySelectorAll("button:not(:disabled)")];
        if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
        else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
    });
    return { open(navigate, trigger) { pendingNavigation = navigate; lastNavigationFocus = trigger; dialog.hidden = false; dialog.querySelector("[data-discard-stay]").focus(); }, close: () => { dialog.hidden = true; pendingNavigation = null; } };
})() : null;
function requestProfileNavigation(navigate, trigger) {
    if (profileIsDirty()) { unsavedDialog?.open(navigate, trigger || document.activeElement); return; }
    navigate();
}
document.addEventListener("click", (event) => {
    if (!profileForm || !profileIsDirty()) return;
    const link = event.target.closest("a[href]");
    if (!link || link.target === "_blank" || link.hasAttribute("download") || link.getAttribute("href")?.startsWith("#")) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin) return;
    event.preventDefault();
    requestProfileNavigation(() => window.location.assign(url.href), link);
}, true);
document.addEventListener("submit", (event) => {
    if (!profileForm || !profileIsDirty() || event.target.matches("[data-profile-form]")) return;
    event.preventDefault();
    requestProfileNavigation(() => event.target.submit(), event.submitter || document.activeElement);
}, true);

// Arm one history entry while dirty. Back/forward may pop it once; restoring that
// entry keeps the current route and opens the same in-page discard dialog.
let historyGuard = false;
let allowBrowserNavigation = false;
const syncHistoryGuard = () => {
    if (!profileForm) return;
    if (profileIsDirty() && !historyGuard) {
        history.pushState({ quizzoProfileGuard: true }, "", window.location.href);
        historyGuard = true;
    }
};
persistedFields.forEach((field) => ["input", "change"].forEach((type) => field.addEventListener(type, syncHistoryGuard)));
window.addEventListener("popstate", () => {
    if (allowBrowserNavigation) { allowBrowserNavigation = false; historyGuard = false; return; }
    if (!profileForm || !profileIsDirty()) { historyGuard = false; return; }
    historyGuard = false;
    history.pushState({ quizzoProfileGuard: true }, "", window.location.href);
    historyGuard = true;
    unsavedDialog?.open(() => { allowBrowserNavigation = true; historyGuard = false; history.back(); }, document.activeElement);
});
window.addEventListener("pageshow", () => { historyGuard = false; syncHistoryGuard(); });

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
        const message = form.querySelector("[data-form-message]");
        if (selector === "[data-password-form]" && message) message.textContent = "";
        if (!validate(form)) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
        if (message) message.textContent = "";
        if (selector === "[data-profile-form]") submitProfile(form, message);
        if (selector === "[data-password-form]") submitPasswordChange(form, message);
    });
}

wireForm("[data-profile-form]", (form) => {
    const valid = validateProfileName?.() === true;
    updateSaveState();
    return valid;
});

async function submitProfile(form, message) {
    const button = form.querySelector('button[type="submit"]') || document.querySelector(`button[form="${form.id}"][type="submit"]`);
    const original = button?.innerHTML;
    saveInProgress = true;
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    window.clearTimeout(saveStatusTimer);
    if (saveStatus) saveStatus.textContent = "Saving your data...";
    if (message) message.textContent = "";
    try {
        const response = await fetch("/profile/edit", {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ name: form.elements.namedItem("name").value }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            setFieldError(form, "name", result.errors?.name || "");
            if (saveStatus) saveStatus.textContent = "Unable to save your data. Please try again.";
            if (message) message.textContent = result.message || "Unable to update your profile.";
            return;
        }
        showProfileSuccess(result.message || "Profile updated successfully.");
        if (saveStatus) saveStatus.textContent = "Saved";
        const nameValue = document.querySelector(".profile-fields dd");
        if (nameValue) nameValue.textContent = result.user.name;
        form.elements.namedItem("name").dataset.savedValue = result.user.name;
        updateSaveState();
    } catch {
        if (saveStatus) saveStatus.textContent = "Unable to save your data. Please try again.";
        if (message) message.textContent = "Unable to update your profile. Check your connection and try again.";
    } finally {
        saveInProgress = false;
        if (button) { button.innerHTML = original; updateSaveState(); window.lucide?.createIcons(); }
        if (saveStatus?.textContent && saveStatus.textContent !== "Saving your data...") {
            saveStatusTimer = window.setTimeout(() => { saveStatus.textContent = ""; }, 3500);
        }
    }
}

const passwordForm = document.querySelector("[data-password-form]");
const newPasswordInput = passwordForm?.elements.namedItem("newPassword");
const confirmPasswordInput = passwordForm?.elements.namedItem("confirmPassword");
const validateNewPassword = newPasswordInput ? bindFieldValidation(newPasswordInput, validateSignupPassword) : null;
const validateConfirmPassword = confirmPasswordInput ? bindFieldValidation(confirmPasswordInput, (value) => validatePasswordConfirmation(value, newPasswordInput.value)) : null;
newPasswordInput?.addEventListener("input", () => validateConfirmPassword?.());
const passwordIsDirty = () => Boolean(passwordForm && ["currentPassword", "newPassword", "confirmPassword"].some((name) => passwordForm.elements.namedItem(name).value));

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
            const field = result.field && form.elements.namedItem(result.field);
            if (field) {
                setFieldError(form, result.field, result.message || "Check this field.");
                if (message) message.textContent = "";
            } else if (message) message.textContent = result.message || "Unable to update your password.";
            return;
        }
        window.location.assign(result.redirect || "/profile/edit?accountSuccess=password");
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

const operationSuccess = document.querySelector("[data-operation-success]")?.dataset.operationSuccess;
if (operationSuccess) showProfileSuccess(operationSuccess);

if (!document.querySelector("[data-profile-password]")) wireForm("[data-password-form]", (form) => {
    const current = form.elements.namedItem("currentPassword").value;
    const currentValid = setFieldError(form, "currentPassword", current ? "" : "Enter your current password.");
    const nextValid = validateNewPassword?.() === true;
    const confirmValid = validateConfirmPassword?.() === true;
    return currentValid && nextValid && confirmValid;
});
