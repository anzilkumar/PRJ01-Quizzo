(() => {
    if (window.TableFooter) return;
    function update(element, { page, pageSize, total }) {
        const size = Math.max(1, Number(pageSize ?? element.dataset.pageSize) || 1);
        const count = Math.max(0, Number(total ?? element.dataset.total) || 0);
        const pages = Math.max(1, Math.ceil(count / size));
        const current = Math.max(1, Math.min(Number(page ?? element.dataset.page) || 1, pages));
        const from = count ? (current - 1) * size + 1 : 0;
        const to = Math.min(current * size, count);
        const shown = count ? to - from + 1 : 0;
        const summary = element.dataset.summary === 'count' || count <= size ? String(shown) : from + '–' + to;
        element.dataset.page = current;
        element.dataset.pageSize = size;
        element.dataset.total = count;
        const label = count === 1 ? (element.dataset.entitySingular || element.dataset.entityLabel) : element.dataset.entityLabel;
        element.querySelector('[data-footer-info]').textContent = 'Showing ' + summary + ' of ' + count + ' ' + label;
        element.querySelector('[data-footer-current]').textContent = current;
        element.querySelector('[data-footer-total]').textContent = ' / ' + pages;
        element.querySelector('[data-footer-prev]').disabled = current <= 1;
        element.querySelector('[data-footer-next]').disabled = current >= pages;
        return current;
    }
    window.TableFooter = { update };
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-footer-prev], [data-footer-next]');
        if (!button || button.disabled) return;
        const footer = button.closest('[data-table-footer]');
        if (!footer) return;
        const page = Number(footer.dataset.page) + (button.hasAttribute('data-footer-prev') ? -1 : 1);
        const pages = Math.max(1, Math.ceil(Number(footer.dataset.total) / Number(footer.dataset.pageSize)));
        if (page < 1 || page > pages) return;
        footer.dispatchEvent(new CustomEvent('tablefooter:pagechange', { bubbles: true, detail: { page } }));
    });
})();
