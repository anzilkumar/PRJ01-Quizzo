import { categoryCode, isManualCategoryCode, parseCategoryName } from "../shared/category.js";

(() => {
    const root = document.querySelector(".categories-page");
    if (!root) return;
    const $ = selector => root.querySelector(selector);
    const dialog = $(".category-dialog");
    const body = $("[data-dialog-body]");
    const submit = $("[data-dialog-submit]");
    const back = $("[data-dialog-back]");
    const errorBox = $("[data-dialog-error]");
    const rows = $("[data-category-rows]");
    const search = $("[data-category-search]");
    const limit = Number($("[data-table-footer]").dataset.pageSize);
    let categories = [], filter = "all", page = 1, busy = false, mode, selected, draft, pending, opener;
    const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const icon = name => '<i data-lucide="' + name + '" aria-hidden="true"></i>';
    const icons = () => window.lucide?.createIcons();
    const numberFormat = new Intl.NumberFormat();
    const usageParts = usage => [
        { count: usage.contests, singular: "contest", plural: "contests" },
        { count: usage.quizzes, singular: "quiz", plural: "quizzes" },
    ];
    const usageText = usage => usageParts(usage).map(({ count, singular, plural }) =>
        count == null ? plural + " unavailable" :
            numberFormat.format(count) + " " + (count === 1 ? singular : plural)
    ).join(" • ");
    const usageMarkup = usage => usageParts(usage).map(({ count, singular, plural }) =>
        count == null ? plural + " unavailable" :
            '<span class="category-usage-count">' + numberFormat.format(count) + '</span> ' + (count === 1 ? singular : plural)
    ).join(" • ");
    const badge = category => '<span class="category-initials">' + escape(categoryCode(category)) + '</span>';
    const hasCodeChange = (parsed, item) => {
        if (!parsed.explicit && item.code && !isManualCategoryCode(item.code)) return false;
        return parsed.code !== categoryCode(item) || (parsed.explicit && !item.code);
    };
    const pill = active => '<span class="status-pill ' + (active ? "active" : "inactive") + '"><span></span>' + (active ? "Active" : "Inactive") + '</span>';
    const summary = item => '<div class="category-summary">' + badge(item) + '<div><strong>' + escape(item.name) + '</strong><p>' + escape(usageText(item.usage)) + '</p></div>' + pill(item.isActive) + '</div>';
    function toast(message) {
        document.dispatchEvent(new CustomEvent("admin:toast", { detail: message }));
    }
    async function request(url, method = "GET", data) {
        const response = await fetch("/admin/categories" + url, {
            method, headers: data ? { "Content-Type": "application/json" } : {},
            body: data ? JSON.stringify(data) : undefined,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) throw new Error(result.message || "Unable to complete the request.");
        return result;
    }
    function render() {
        const q = search.value.trim().toLocaleLowerCase();
        const active = categories.filter(c => c.isActive).length;
        const counts = { all: categories.length, active, inactive: categories.length - active };
        root.querySelectorAll("[data-filter]").forEach(button => {
            const key = button.dataset.filter;
            button.textContent = ({ all: "All Categories", active: "Active", inactive: "Inactive" })[key] + " (" + counts[key] + ")";
            button.setAttribute("aria-pressed", String(key === filter));
        });
        const matches = categories.filter(c => (filter === "all" || c.isActive === (filter === "active")) &&
            (c.name.toLocaleLowerCase().includes(q) || categoryCode(c).toLocaleLowerCase().includes(q)));
        const pages = Math.max(1, Math.ceil(matches.length / limit));
        page = Math.max(1, Math.min(page, pages));
        const start = (page - 1) * limit;
        const visible = matches.slice(start, start + limit);
        rows.innerHTML = visible.length ? visible.map(c => {
            const used = Object.values(c.usage).some(n => n > 0);
            const deleteTitle = c.canDelete ? "Delete" : used ? "In use — deactivate instead." : "Usage unavailable";
            return '<tr><td><div class="category-name">' + badge(c) + '<strong title="' + escape(c.name) + '">' + escape(c.name) + '</strong></div></td>' +
                '<td><span class="category-usage" title="' + escape(usageText(c.usage)) + '">' + icon(used ? "layers" : "hourglass") + '<span>' + usageMarkup(c.usage) + '</span></span></td>' +
                '<td>' + pill(c.isActive) + '</td><td><div class="category-actions">' +
                '<button type="button" class="icon-button" data-action="edit" data-id="' + c._id + '" title="Edit" aria-label="Edit ' + escape(c.name) + '">' + icon("pencil") + '</button>' +
                '<button type="button" class="icon-button" data-action="status" data-id="' + c._id + '" title="' + (c.isActive ? "Deactivate" : "Activate") + '" aria-label="' + (c.isActive ? "Deactivate" : "Activate") + ' ' + escape(c.name) + '">' + icon("power") + '</button>' +
                '<span title="' + deleteTitle + '"><button type="button" class="icon-button category-delete" data-action="delete" data-id="' + c._id + '" title="' + deleteTitle + '" aria-label="Delete ' + escape(c.name) + '" ' + (c.canDelete ? "" : "disabled") + '>' + icon("trash-2") + '</button></span></div></td></tr>';
        }).join("") : '<tr><td colspan="4" class="category-empty-cell"><div class="users-empty-state"><span class="users-empty-icon">' + icon("shapes") + '</span><strong>' +
            (q ? 'No categories match your search' : filter === "inactive" ? 'No inactive categories' : filter === "active" ? 'No active categories' : 'No categories yet') + '</strong>' +
            '<p class="users-empty-helper">' + (q ? 'Try a different search term.' : filter !== "all" ? 'Change the status filter to see other categories.' : 'Add a category to organize contests and quizzes.') + '</p>' +
            (q || filter !== "all" ? '<button class="button button-quiet" type="button" data-clear="' + (q ? 'search' : 'filter') + '">Clear</button>' : '') + '</div></td></tr>';
        window.TableFooter.update($("[data-table-footer]"), { page, pageSize: limit, total: matches.length });
        icons();
    }
    async function refresh() {
        categories = (await request("/data")).categories;
        render();
    }
    function setBusy(value) {
        busy = value;
        dialog.querySelectorAll("button, input").forEach(el => { el.disabled = value || el.hasAttribute("data-locked"); });
        if (!value && (mode === "add" || mode === "edit")) validate();
    }
    function showError(message) {
        errorBox.textContent = message || "";
        errorBox.hidden = !message;
    }
    function heading(title, subtitle = "") {
        dialog.dataset.mode = mode;
        $("#category-dialog-title").textContent = title;
        const sub = $("[data-dialog-subtitle]");
        sub.textContent = subtitle;
        sub.hidden = !subtitle;
        showError("");
    }
    function open() {
        if (!dialog.open) {
            opener = document.activeElement;
            dialog.showModal();
        }
        icons();
        (body.querySelector("input") || back).focus();
    }
    function validate() {
        const input = body.querySelector("[name=name]");
        if (!input) return;
        const parsed = parseCategoryName(input.value);
        const name = parsed.name;
        const duplicate = categories.some(c => c._id !== selected?._id && c.name.toLocaleLowerCase() === name.toLocaleLowerCase());
        const active = body.querySelector("[name=active]").checked;
        const counter = body.querySelector("[data-counter]");
        counter.textContent = input.value.length + " / 50";
        counter.classList.toggle("category-counter-limit", input.value.length >= 50);
        const toggle = body.querySelector("[name=active]");
        toggle.setAttribute("aria-checked", String(active));
        toggle.title = active ? "Active" : "Inactive";
        const message = input.value && parsed.error ? parsed.error : duplicate && name ? "A category with this name already exists." : "";
        const nameError = body.querySelector("[data-name-error]");
        nameError.textContent = message;
        nameError.hidden = !message;
        input.setAttribute("aria-invalid", String(Boolean(message)));
        showError("");
        const codeChanged = mode === "edit" && hasCodeChange(parsed, selected);
        submit.disabled = busy || Boolean(parsed.error) || duplicate ||
            (mode === "edit" && name === selected.name && !codeChanged && active === selected.isActive);
    }
    function editForm(item) {
        mode = item ? "edit" : "add";
        selected = item || null;
        heading(item ? "Edit Category" : "Add Category", item ? "Update the category name and visibility status." : "");
        const name = draft?.input ?? (item ? item.name + (isManualCategoryCode(item.code) ? " (" + item.code + ")" : "") : "");
        const active = item ? draft?.isActive ?? item.isActive : true;
        body.innerHTML = '<div class="category-field"><div class="category-field-heading">' +
            '<label for="category-name">Category Name</label><span data-counter aria-live="polite"></span></div>' +
            '<input id="category-name" name="name" required aria-describedby="category-name-error" placeholder="Enter category name (QZ)" value="' + escape(name) + '">' +
            '<span id="category-name-error" class="category-name-error" data-name-error aria-live="polite" hidden></span></div>' +
            (item ? '<p class="category-edit-note">Note : Updated category details will be used for future quizzes and contests.</p>' : '') +
            '<label class="category-toggle"' + (item ? '' : ' title="New categories are active by default"') + '><span>Category status</span><span class="category-switch">' +
            '<input type="checkbox" name="active" role="switch" aria-label="Category status" ' +
            (item ? '' : 'disabled data-locked aria-disabled="true" title="New categories are active by default" ') + (active ? "checked" : "") + '>' +
            '<span class="category-switch-track" aria-hidden="true"></span></span></label>';
        back.textContent = "Cancel";
        submit.textContent = item ? "Save Changes" : "Save Category";
        validate();
        open();
    }
    function confirmation(kind, item) {
        mode = kind;
        selected = item;
        heading(({ rename: "Rename this category?", activate: "Activate this category?", deactivate: "Deactivate this category?", delete: "Delete this category?" })[kind]);
        back.textContent = pending ? "Go back" : "Cancel";
        submit.disabled = false;
        if (kind === "rename") {
            body.innerHTML = '<p class="category-rename">' + escape(item.name) + ' → ' + escape(draft.name) + '</p><p>This name will be updated everywhere this category is used, including ' + escape(usageText(item.usage)) + '. Existing content will keep its link to this category.</p>';
            submit.textContent = "Confirm Rename";
        } else if (kind === "delete") {
            const usage = item.usage;
            const note = usage.contests == null || usage.quizzes == null
                ? "Usage details are unavailable, so whether quizzes or contests are associated with this category cannot be confirmed. Deletion is permanent and cannot be undone."
                : usage.contests > 0
                    ? "This category is associated with " + usageText({ contests: usage.contests, quizzes: 0 }) + ". Remove its associated contests before deleting the category. Deletion is permanent and cannot be undone."
                    : usage.quizzes > 0
                        ? "This category is associated with " + usageText({ contests: 0, quizzes: usage.quizzes }) + ". Associated quizzes do not prevent deletion. Deletion is permanent and cannot be undone."
                        : "This category has no associated quizzes or contests and can be safely removed. Deletion is permanent and cannot be undone.";
            body.innerHTML = "<p>" + escape(note) + "</p>";
            submit.textContent = "Delete";
        } else {
            body.innerHTML = summary(item) + "<p>" + (kind === "activate" ?
                "This category will be selectable again when creating new contests or quizzes." :
                "This category will no longer be selectable when creating new contests or quizzes. Existing content using this category will not be affected.") + "</p>";
            submit.textContent = kind === "activate" ? "Activate" : "Deactivate";
        }
        open();
    }
    function backAction() {
        if (busy) return;
        if (pending) {
            const item = selected;
            pending = null;
            editForm(item);
        } else dialog.close();
    }
    async function save(url, method, data) {
        if (busy) return;
        setBusy(true);
        showError("");
        let result;
        try { result = await request(url, method, data); }
        catch (error) { setBusy(false); showError(error.message); return; }
        setBusy(false);
        pending = null;
        draft = null;
        dialog.close();
        toast(mode === "deactivate" ? "Category Deactivated" : mode === "activate" ? "Category Activated" : result.message);
        try { await refresh(); } catch (error) { toast("Saved. Unable to refresh categories."); }
    }
    submit.addEventListener("click", () => {
        if (busy) return;
        if (mode === "add" || mode === "edit") {
            const input = body.querySelector("[name=name]").value;
            const parsed = parseCategoryName(input);
            if (parsed.error || submit.disabled) return;
            const name = parsed.name;
            const isActive = body.querySelector("[name=active]").checked;
            draft = { name, input, isActive };
            if (mode === "add") return save("", "POST", { name: input, isActive });
            const codeChanged = hasCodeChange(parsed, selected);
            const values = name !== selected.name || codeChanged ? { name: input, isActive } : { isActive };
            pending = { rename: name !== selected.name, deactivate: selected.isActive && !isActive &&
                Object.values(selected.usage).some(n => n === null || n > 0) };
            if (pending.rename) return confirmation("rename", selected);
            if (pending.deactivate) return confirmation("deactivate", selected);
            return save("/" + selected._id, "PATCH", values);
        }
        if (mode === "rename" && pending?.deactivate) {
            pending.rename = false;
            return confirmation("deactivate", selected);
        }
        if (pending) {
            const codeChanged = hasCodeChange(parseCategoryName(draft.input), selected);
            return save("/" + selected._id, "PATCH", draft.name !== selected.name || codeChanged ?
                { name: draft.input, isActive: draft.isActive } : { isActive: draft.isActive });
        }
        if (mode === "delete") return save("/" + selected._id, "DELETE");
        return save("/" + selected._id, "PATCH", { isActive: mode === "activate" });
    });
    body.addEventListener("input", () => { if (mode === "add" || mode === "edit") validate(); });
    back.addEventListener("click", backAction);
    $("[data-dialog-close]").addEventListener("click", backAction);
    dialog.addEventListener("cancel", event => { event.preventDefault(); backAction(); });
    dialog.addEventListener("click", event => { if (event.target === dialog) backAction(); });
    dialog.addEventListener("close", () => {
        pending = null; draft = null;
        if (opener?.isConnected) opener.focus();
    });
    $("[data-category-add]").addEventListener("click", () => { draft = null; pending = null; editForm(null); });
    search.addEventListener("input", () => { page = 1; render(); });
    root.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
        filter = button.dataset.filter; page = 1; render();
    }));
    $("[data-table-footer]").addEventListener("tablefooter:pagechange", event => { page = event.detail.page; render(); });
    rows.addEventListener("click", async event => {
        const clear = event.target.closest("[data-clear]");
        if (clear) {
            if (clear.dataset.clear === "search") search.value = "";
            else filter = "all";
            page = 1; render(); return;
        }
        const button = event.target.closest("[data-action]");
        if (!button || busy) return;
        const action = button.dataset.action;
        button.disabled = true;
        try {
            const item = (await request("/" + button.dataset.id)).category;
            draft = null; pending = null;
            if (action === "edit") editForm(item);
            else if (action === "status") confirmation(item.isActive ? "deactivate" : "activate", item);
            else if (item.canDelete) confirmation("delete", item);
            else toast("Category is in use or usage cannot be verified.");
        } catch (error) { toast(error.message); }
        finally { button.disabled = false; }
    });
    refresh().catch(error => { rows.innerHTML = '<tr><td colspan="4">' + escape(error.message) + '</td></tr>'; });
})();

