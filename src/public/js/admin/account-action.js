(() => {
    const dialog = document.querySelector('.account-action-dialog');
    if (!dialog) return;
    const note = dialog.querySelector('textarea');
    const count = dialog.querySelector('[data-account-count]');
    const confirm = dialog.querySelector('[data-account-confirm]');
    const status = dialog.querySelector('[data-account-status]');
    const statusText = document.createTextNode('');
    status.append(statusText);
    let trigger;
    let closing = false;
    const minWords = 1;
    const maxWords = 100;

    function countWords(value) {
        const trimmed = value.trim();
        return trimmed ? trimmed.split(/\s+/).length : 0;
    }

    function updateNote() {
        let wordCount = countWords(note.value);
        if (wordCount > maxWords) {
            const caret = note.selectionEnd;
            const before = note.value.slice(0, caret);
            const after = note.value.slice(caret);
            let low = 0;
            let high = before.length;
            while (low < high) {
                const middle = Math.ceil((low + high) / 2);
                if (countWords(before.slice(0, middle) + after) <= maxWords) low = middle;
                else high = middle - 1;
            }
            // Avoid leaving half of a Unicode surrogate pair at the caret.
            if (low > 0 && /[\uD800-\uDBFF]/.test(before[low - 1])) low--;
            note.value = before.slice(0, low) + after;
            note.setSelectionRange(low, low);
            wordCount = countWords(note.value);
        }
        count.textContent = `${wordCount} / ${maxWords}`;
        confirm.disabled = wordCount < minWords || wordCount > maxWords;
    }

    function resetNote() {
        note.value = '';
        updateNote();
    }

    function openAccountActionModal(userData, source = document.activeElement) {
        if (dialog.open || closing) return;
        trigger = source;
        const name = userData.name || '—';
        dialog.querySelector('[data-account-name]').textContent = name;
        dialog.querySelector('[data-account-email]').textContent = userData.email || '—';
        dialog.querySelector('[data-account-initials]').textContent =
            name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
        const value = String(userData.status || '').toLowerCase();
        status.className = 'status-pill';
        status.hidden = !value;
        if (value === 'active') status.classList.add('active');
        statusText.textContent = value ? value[0].toUpperCase() + value.slice(1) : '';
        resetNote();
        dialog.showModal();
        note.focus();
    }

    function closeAccountActionModal() {
        if (!dialog.open || closing) return;
        closing = true;
        dialog.classList.add('is-closing');
        const finish = () => dialog.close();
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
        else setTimeout(finish, 140);
    }

    window.openAccountActionModal = openAccountActionModal;
    document.querySelectorAll('[data-account-action]').forEach(button => {
        button.addEventListener('click', () => openAccountActionModal(button.dataset, button));
    });
    note.addEventListener('input', updateNote);
    dialog.querySelectorAll('[data-account-close]').forEach(button => {
        button.addEventListener('click', closeAccountActionModal);
    });
    // Confirmation is a visual placeholder. No account action is performed.
    confirm.addEventListener('click', event => event.preventDefault());
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeAccountActionModal();
    });
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) closeAccountActionModal();
    });
    dialog.addEventListener('keydown', event => {
        if (event.key !== 'Tab') return;
        const items = [...dialog.querySelectorAll('button:not(:disabled), textarea:not(:disabled)')];
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });
    dialog.addEventListener('close', () => {
        resetNote();
        dialog.classList.remove('is-closing');
        closing = false;
        trigger?.focus();
    });
})();
