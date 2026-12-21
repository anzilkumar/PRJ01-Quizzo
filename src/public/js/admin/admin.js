window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    document.documentElement.style.visibility = "hidden";
    window.location.reload();
});

document.addEventListener("DOMContentLoaded", () => {
    if (window.lucide) lucide.createIcons();
    const sidebar = document.querySelector("#admin-sidebar");
    const scrim = document.querySelector("[data-close-menu]");
    const closeMenu = () => {
        sidebar?.classList.remove("is-open");
        if (scrim) scrim.hidden = true;
    };
    document
        .querySelector("[data-open-menu]")
        ?.addEventListener("click", () => {
            sidebar?.classList.add("is-open");
            if (scrim) scrim.hidden = false;
        });
    scrim?.addEventListener("click", closeMenu);
    const themeToggle = document.querySelector("[data-theme-toggle]");
    const root = document.documentElement;
    const updateThemeToggle = () => {
        const isDark = root.classList.contains("admin-dark");
        themeToggle?.setAttribute(
            "aria-label",
            `Switch to ${isDark ? "light" : "dark"} mode`,
        );
        themeToggle?.setAttribute("aria-pressed", String(isDark));
        const icon = themeToggle?.querySelector("[data-lucide]");
        if (icon) icon.setAttribute("data-lucide", isDark ? "sun" : "moon");
        if (window.lucide) window.lucide.createIcons();
    };
    updateThemeToggle();
    themeToggle?.addEventListener("click", () => {
        const isDark = root.classList.toggle("admin-dark");
        try {
            localStorage.setItem("quizzo-admin-theme", isDark ? "dark" : "light");
        } catch (e) {}
        updateThemeToggle();
    });
    const liveClock = document.querySelector("[data-live-clock]");
    if (liveClock && liveClock.dataset.clockStarted !== "true") {
        liveClock.dataset.clockStarted = "true";
        const months = [
            "JAN",
            "FEB",
            "MAR",
            "APR",
            "MAY",
            "JUN",
            "JUL",
            "AUG",
            "SEP",
            "OCT",
            "NOV",
            "DEC",
        ];
        const updateClock = () => {
            const now = new Date();
            const day = String(now.getDate()).padStart(2, "0");
            const month = months[now.getMonth()];
            const year = now.getFullYear();
            const hour = String(now.getHours() % 12 || 12).padStart(2, "0");
            const minute = String(now.getMinutes()).padStart(2, "0");
            const second = String(now.getSeconds()).padStart(2, "0");
            const meridiem = now.getHours() < 12 ? "AM" : "PM";
            liveClock.textContent = `${day} ${month} ${year}, ${hour}:${minute}:${second} ${meridiem}`;
        };
        updateClock();
        window.setInterval(updateClock, 1000);
    }
    const profile = document.querySelector("[data-profile-menu]");
    document.querySelector("[data-admin-logout]")?.addEventListener("click", async () => {
        try {
            const response = await fetch("/admin/logout", { method: "POST", headers: { Accept: "application/json" } });
            if (response.ok) window.location.assign("/admin");
        } catch { window.location.assign("/admin"); }
    });
    const profileToggle = document.querySelector("[data-menu-toggle]");
    if (profile && profileToggle) {
        const setProfileOpen = (open, restoreFocus = false) => {
            profile.hidden = !open;
            profileToggle.setAttribute("aria-expanded", String(open));
            if (restoreFocus) profileToggle.focus();
        };
        profileToggle.addEventListener("click", () =>
            setProfileOpen(profile.hidden),
        );
        document.addEventListener("click", (event) => {
            if (
                !profile.contains(event.target) &&
                !profileToggle.contains(event.target)
            )
                setProfileOpen(false);
        });
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && !profile.hidden) {
                setProfileOpen(false, true);
            }
        });
    }
    document.querySelectorAll("[data-password-toggle]").forEach((button) =>
        button.addEventListener("click", () => {
            const input = button.closest(".input-wrap")?.querySelector("input");
            if (!input) return;
            const visible = input.type === "password";
            input.type = visible ? "text" : "password";
            button.setAttribute("aria-pressed", String(visible));
            button.setAttribute(
                "aria-label",
                visible ? "Hide password" : "Show password",
            );
            const eye = button.querySelector("[data-eye]");
            const eyeOff = button.querySelector("[data-eye-off]");
            if (eye) eye.style.display = visible ? "none" : "";
            if (eyeOff) eyeOff.style.display = visible ? "" : "none";
        }),
    );
    const toastContainer = document.createElement("div");
    toastContainer.className = "admin-toast-container";
    toastContainer.setAttribute("aria-label", "Notifications");
    document.body.append(toastContainer);
    const activeToasts = [];
    const showToast = (message, type = "success") => {
        if (activeToasts.length >= 3) dismissToast(activeToasts[0]);
        const toast = document.createElement("div");
        toast.textContent = message;
        const variant = ["success", "warning", "error", "info"].includes(type) ? type : "success";
        toast.className = "admin-toast admin-toast--" + variant;
        toast.dataset.type = variant;
        toast.setAttribute("role", variant === "error" ? "alert" : "status");
        toast.setAttribute("aria-live", variant === "error" ? "assertive" : "polite");
        toastContainer.append(toast);
        const entry = { element: toast, remaining: 3600, started: 0, timer: 0, exitTimer: 0 };
        activeToasts.push(entry);
        requestAnimationFrame(() => toast.classList.add("is-visible"));
        resumeToastTimer(entry);
        toast.addEventListener("mouseenter", () => {
            clearTimeout(entry.timer);
            entry.remaining -= Date.now() - entry.started;
        });
        toast.addEventListener("mouseleave", () => resumeToastTimer(entry));
    };
    function dismissToast(entry) {
        clearTimeout(entry.timer);
        if (!activeToasts.includes(entry)) return;
        entry.element.classList.remove("is-visible");
        entry.element.classList.add("is-leaving");
        entry.exitTimer = setTimeout(() => {
            entry.element.remove();
            const index = activeToasts.indexOf(entry);
            if (index !== -1) activeToasts.splice(index, 1);
        }, 150);
    }
    function resumeToastTimer(entry) {
        clearTimeout(entry.timer);
        entry.started = Date.now();
        entry.timer = setTimeout(() => dismissToast(entry), entry.remaining);
    }
    document.addEventListener("admin:toast", event => showToast(event.detail, event.toastType || "success"));
    document.querySelectorAll("[data-range-tabs]");
    document.querySelectorAll(".range-tab").forEach((tab) =>
        tab.addEventListener("click", () => {
            document.querySelectorAll(".range-tab").forEach((item) => {
                item.classList.toggle("active", item === tab);
                item.setAttribute("aria-selected", String(item === tab));
            });
        }),
    );
    const search = document.querySelector("[data-search]");
    search?.addEventListener("input", () => {
        const term = search.value.trim().toLowerCase();
        let visible = 0;
        document.querySelectorAll("[data-row]").forEach((row) => {
            const show = row.textContent.toLowerCase().includes(term);
            row.hidden = !show;
            if (show) visible++;
        });
        const empty = document.querySelector("[data-empty]");
        if (empty) empty.hidden = visible > 0;
        const count = document.querySelector("[data-result-count]");
        if (count)
            count.textContent = `Showing ${visible} record${visible === 1 ? "" : "s"}`;
    });
    const filter = document.querySelector("[data-filter]");
    filter?.addEventListener("change", () => {
        const term = (search?.value || "").toLowerCase();
        let visible = 0;
        document.querySelectorAll("[data-row]").forEach((row) => {
            const show =
                row.textContent.toLowerCase().includes(term) &&
                (!filter.value || row.textContent.includes(filter.value));
            row.hidden = !show;
            if (show) visible++;
        });
        const empty = document.querySelector("[data-empty]");
        if (empty) empty.hidden = visible > 0;
        const count = document.querySelector("[data-result-count]");
        if (count)
            count.textContent = `Showing ${visible} record${visible === 1 ? "" : "s"}`;
    });
    // TODO [ADMIN-LIST-03]: WIRE REAL ADMIN ROW ACTIONS
    // Priority: MEDIUM
    // Depends on: ADMIN-LIST-02 and each feature's authorized CRUD routes
    // Implementation steps: bind controls to actual record IDs; confirm destructive actions; show server
    // success/failure safely; never infer authorization from the rendered button or client-supplied role.
    // Responsibility: browser code handles interaction only; server routes/middleware/services authorize and mutate.
    // Expected outcome: list actions reflect persisted server state without preview dialogs or fake records.
    // Completion criteria: valid action, rejected action, stale row, and server-error states are usable.
    // Concepts: client/server trust boundary, progressive enhancement, async UI state.
    document
        .querySelector("[data-editor-form]")
        ?.addEventListener("submit", (event) => {
            event.preventDefault();
            showToast("Preview only — nothing was saved.");
        });
    if (window.gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches)
        gsap.from(".admin-content > *", {
            y: 10,
            opacity: 0,
            duration: 0.42,
            stagger: 0.06,
            ease: "power2.out",
        });
});
