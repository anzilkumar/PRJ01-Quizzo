/**
 * Quizzo — Theme System
 * Handles light/dark mode toggle, persistence, and smooth transitions.
 * User Portal theme only. Admin pages use their independent admin theme.
 */

(function () {
    "use strict";

    const STORAGE_KEY = "quizzo-user-theme";
    const THEMES = { LIGHT: "light", DARK: "dark" };

    // ── Internal helpers ───────────────────────────────────────────────────

    function getStoredTheme() {
        try {
            return localStorage.getItem(STORAGE_KEY);
        } catch {
            return null;
        }
    }

    function storeTheme(theme) {
        try {
            localStorage.setItem(STORAGE_KEY, theme);
        } catch {
            /* storage unavailable */
        }
    }

    function normalizeTheme(theme) {
        return theme === THEMES.LIGHT ? THEMES.LIGHT : THEMES.DARK;
    }

    function applyTheme(theme, persist = true) {
        theme = normalizeTheme(theme);
        const root = document.documentElement;
        root.classList.remove(THEMES.LIGHT, THEMES.DARK);
        root.classList.add(theme);
        if (persist) storeTheme(theme);

        // Update all toggle buttons / icons on the page
        document
            .querySelectorAll("[data-theme-toggle]")
            .forEach(function (btn) {
                updateToggleButton(btn, theme);
            });

        // Dispatch a custom event so individual pages can react if needed
        document.dispatchEvent(
            new CustomEvent("quizzo:themechange", { detail: { theme: theme } }),
        );
    }

    function getCurrentTheme() {
        const root = document.documentElement;
        if (root.classList.contains(THEMES.DARK)) return THEMES.DARK;
        if (root.classList.contains(THEMES.LIGHT)) return THEMES.LIGHT;
        return normalizeTheme(root.classList.contains(THEMES.LIGHT) ? THEMES.LIGHT : root.classList.contains(THEMES.DARK) ? THEMES.DARK : getStoredTheme());
    }

    function toggleTheme() {
        const current = getCurrentTheme();
        const next = current === THEMES.DARK ? THEMES.LIGHT : THEMES.DARK;
        applyTheme(next);
    }

    // ── Toggle button icon update ──────────────────────────────────────────

    function updateToggleButton(btn, theme) {
        const sunIcon = btn.querySelector('[data-theme-icon="sun"]');
        const moonIcon = btn.querySelector('[data-theme-icon="moon"]');
        const label = btn.querySelector("[data-theme-label]");

        if (theme === THEMES.DARK) {
            if (sunIcon) sunIcon.style.display = "";
            if (moonIcon) moonIcon.style.display = "none";
            if (label) label.textContent = "Light mode";
            btn.setAttribute("aria-label", "Switch to light mode");
            btn.setAttribute("aria-pressed", "true");
        } else {
            if (sunIcon) sunIcon.style.display = "none";
            if (moonIcon) moonIcon.style.display = "";
            if (label) label.textContent = "Dark mode";
            btn.setAttribute("aria-label", "Switch to dark mode");
            btn.setAttribute("aria-pressed", "false");
        }
    }

    // ── Initialise ─────────────────────────────────────────────────────────

    function wireToggles() {
        // Wire up all toggle buttons present in the DOM now
        document
            .querySelectorAll("[data-theme-toggle]")
            .forEach(function (btn) {
                if (btn._quizzoThemeWired) return;
                btn._quizzoThemeWired = true;
                btn.addEventListener("click", toggleTheme);
            });
    }

    // Apply synchronously when loaded in <head>, before stylesheet paint.
    applyTheme(getStoredTheme() || THEMES.DARK, false);
    // Bind controls once their markup exists.
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", wireToggles, { once: true });
    } else {
        wireToggles();
    }

    // ── Public API (accessible via window.QuizzoTheme) ─────────────────────
    window.QuizzoTheme = {
        apply: applyTheme,
        toggle: toggleTheme,
        current: getCurrentTheme,
    };
})();
