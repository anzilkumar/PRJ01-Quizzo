const emailLooksValid = (value) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
function setError(form, name, message) {
    const input = form.elements.namedItem(name);
    const error = form.querySelector(`[data-error-for="${name}"]`);
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
    if (error) {
        error.textContent = message;
        error.hidden = !message;
    }
    return !message;
}
function attachValidatedForm(selector, validate) {
    const form = document.querySelector(selector);
    if (!form) return;
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!validate(form)) {
            form.querySelector('[aria-invalid="true"]')?.focus();
            return;
        }
        const status = form.querySelector("[data-form-message]");
        if (status) status.textContent = "";
        if (form.matches("[data-admin-password-form]")) {
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            try {
                const response = await fetch("/admin/profile/password", {
                    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
                    body: JSON.stringify(Object.fromEntries(new FormData(form))),
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.message || "Unable to update password.");
                if (status) status.textContent = result.message;
                window.location.assign(result.redirect);
            } catch (error) { if (status) status.textContent = error.message; }
            finally { button.disabled = false; }
        }
    });
}
attachValidatedForm("[data-admin-profile-form]", (form) => {
    const name = form.elements.namedItem("name").value.trim();
    const email = form.elements.namedItem("email").value.trim();
    const nameValid = setError(
        form,
        "name",
        name.length < 3
            ? "Enter a name with at least 3 characters."
            : name.length > 50
              ? "Name must be 50 characters or fewer."
              : "",
    );
    const emailValid = setError(
        form,
        "email",
        emailLooksValid(email) ? "" : "Enter a valid email address.",
    );
    return nameValid && emailValid;
});
attachValidatedForm("[data-admin-password-form]", (form) => {
    const current = form.elements.namedItem("currentPassword").value;
    const next = form.elements.namedItem("newPassword").value;
    const confirm = form.elements.namedItem("confirmPassword").value;
    const currentValid = setError(
        form,
        "currentPassword",
        current ? "" : "Enter your current password.",
    );
    const nextValid = setError(
        form,
        "newPassword",
        !next
            ? "Enter a new password."
            : next.length < 8
              ? "Password must be at least 8 characters."
              : "",
    );
    const confirmValid = setError(
        form,
        "confirmPassword",
        !confirm
            ? "Confirm your new password."
            : confirm !== next
              ? "Passwords do not match."
              : "",
    );
    return currentValid && nextValid && confirmValid;
});
document.querySelectorAll("[data-admin-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
        const input = button
            .closest(".admin-password-wrap")
            ?.querySelector("input");
        if (!input) return;
        const visible = input.type === "password";
        input.type = visible ? "text" : "password";
        button.setAttribute(
            "aria-label",
            `${visible ? "Hide" : "Show"} ${input.name.replace(/([A-Z])/g, " $1").toLowerCase()}`,
        );
        button.innerHTML = `<i data-lucide="${visible ? "eye-off" : "eye"}"></i>`;
        window.lucide?.createIcons();
    });
});
