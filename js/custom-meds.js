/**
 * Custom Meds — "+ Add Medication" for each cat on the intake form.
 *
 * An added med is either a catalog med (dose worked out from the cat's weight
 * via MedCalculator) or an "Other" med with a typed name and dose. Each one has:
 *   { medId, name, doseText, days, timesPerDay, status, enabled }
 *     medId       — MedsData id, or '' for an "Other" med
 *     name        — display name ("Other" meds only; catalog meds use the catalog)
 *     doseText    — typed dose ("Other" meds only)
 *     days        — course length in days (1–21)
 *     timesPerDay — 1, 2 or 3
 *     status      — 'todo' | 'done' ('done' = first dose given at intake)
 *
 * The DOM rows are the source of truth, like the built-in meds: `read()`
 * reads them back, `restore()` rebuilds them.
 *
 * Checklist: each dose of the day gets its own column ("AM", "PM"…), so every
 * checkbox is one dose. A dose given at intake shows as a pre-checked box on
 * the intake date, matching Panacur/Ponazuril.
 */

const CustomMeds = (() => {
    const MAX_DAYS = 21;
    const STATUS_TODO = 'todo';
    const STATUS_DONE = 'done';

    // Catalog meds that already have their own row on the form.
    const BUILT_IN_IDS = new Set([
        'panacur', 'ponazuril', 'pyrantel', 'drontal', 'droncit',
        'nexgard-combo', 'revolution', 'advantage-ii', 'capstar'
    ]);

    // Starting values for days / doses per day, taken from the catalog's
    // calculation notes. Anything not listed starts at once a day for 1 day.
    // Always editable on the row.
    const DEFAULT_SCHEDULES = {
        'doxycycline': { timesPerDay: 1, days: 10 },             // SID × 10 days
        'famciclovir': { timesPerDay: 3, days: 7 },              // TID × 5–7 days
        'itrafungol': { timesPerDay: 1, days: 7 },               // SID, week on / week off
        'cerenia': { timesPerDay: 1, days: 1 },                  // every 24h
        'cerenia-injectable': { timesPerDay: 1, days: 1 },       // every 24h
        'ondansetron-tablets': { timesPerDay: 3, days: 1 },      // every 8h
        'ondansetron-injectable': { timesPerDay: 3, days: 1 }    // every 8h
    };

    const SLOT_LABELS = {
        1: [''],
        2: ['AM', 'PM'],
        3: ['AM', 'Mid', 'PM']
    };

    let uidCounter = 0;

    // ==========================================
    // Helpers
    // ==========================================

    function escapeHtml(s) {
        return String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function clampDays(n) {
        const v = parseInt(n, 10);
        if (!Number.isFinite(v) || v < 1) return 1;
        return Math.min(v, MAX_DAYS);
    }

    function clampTimes(n) {
        const v = parseInt(n, 10);
        return v === 2 || v === 3 ? v : 1;
    }

    function round2(n) {
        return Math.round(n * 100) / 100;
    }

    function pickableMeds() {
        return MedsData.all()
            .filter(med => !BUILT_IN_IDS.has(med.id))
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }

    function displayName(entry) {
        if (entry.medId) {
            const med = MedsData.byId(entry.medId);
            return med ? med.name : entry.medId;
        }
        return (entry.name || '').trim() || 'Other medication';
    }

    function weightLbFor(kittenId) {
        const input = document.getElementById(Constants.ID.weight(kittenId));
        const grams = input ? parseFloat(input.value) : 0;
        return grams > 0 ? AppState.convertToPounds(grams) : 0;
    }

    /**
     * Work out one dose for an added med.
     * @returns {{display: string, isOutOfRange: boolean, amount: (number|number[]|null), unit: string}}
     *   amount — number, [min, max] for range doses, or null when it can't be
     *   added up (tablet fractions, typed doses).
     */
    function computeDose(entry, weightLb) {
        if (!entry.medId) {
            const text = (entry.doseText || '').trim();
            return { display: text, isOutOfRange: false, amount: null, unit: '' };
        }

        const med = MedsData.byId(entry.medId);
        if (!med || !(weightLb > 0)) {
            return { display: '', isOutOfRange: false, amount: null, unit: '' };
        }

        const result = MedCalculator.compute(med, weightLb);
        if (result.isOutOfRange) {
            return { display: Constants.MESSAGES.OUT_OF_RANGE, isOutOfRange: true, amount: null, unit: med.unit };
        }

        const unit = med.unit === 'tablet' ? 'tablet' : med.unit;
        let amount = null;
        if (Array.isArray(result.value)) {
            amount = [round2(result.value[0]), round2(result.value[1])];
        } else if (typeof result.value === 'number') {
            amount = round2(result.value);
        }

        // Match the main form's dose style: "0.25 mL", "1.2–1.5 mg", "½ tablet(s)"
        let display;
        if (Array.isArray(amount)) {
            display = `${AppState.formatDose(amount[0])}–${AppState.formatDose(amount[1])} ${unit}`;
        } else if (typeof amount === 'number') {
            display = `${AppState.formatDose(amount)} ${unit}`;
        } else {
            display = `${result.value} tablet(s)`;
        }

        return { display, isOutOfRange: false, amount, unit };
    }

    function frequencyText(timesPerDay) {
        return timesPerDay === 1 ? 'once a day' : `${timesPerDay}× a day`;
    }

    // ==========================================
    // Form markup
    // ==========================================

    function renderSection(kittenId) {
        return `
            <div class="custom-meds" id="${kittenId}-custom-meds">
                <div class="custom-meds-list" id="${kittenId}-custom-meds-list"></div>
                <button type="button" class="custom-meds-add-btn" id="${kittenId}-custom-meds-add">+ Add Medication</button>
            </div>
        `;
    }

    /**
     * The "Add Medication" modal. One <dialog> shared by every cat, created on
     * first use; `pickerKittenId` says which cat it was opened from. With more
     * than one cat, picking a med leads to a second step: this cat or all cats.
     */
    let picker = null;
    let pickerKittenId = null;

    function getPicker() {
        if (picker) return picker;

        const dialog = document.createElement('dialog');
        dialog.className = 'custom-meds-modal';
        dialog.setAttribute('aria-labelledby', 'custom-meds-modal-title');
        // Everything sits in an inner box with the padding, so a click whose
        // target is the <dialog> itself can only be on the dimmed backdrop.
        dialog.innerHTML = `
          <div class="custom-meds-modal-body">
            <div class="custom-meds-modal-header">
                <h3 id="custom-meds-modal-title">Add Medication</h3>
                <button type="button" class="custom-meds-modal-cancel">Cancel</button>
            </div>
            <input type="search" class="custom-meds-modal-search" placeholder="Search medications" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search medications">
            <div class="custom-meds-modal-list">
                ${pickableMeds().map(med => `
                    <button type="button" class="custom-meds-option" data-med-id="${escapeHtml(med.id)}" data-search="${escapeHtml(med.name.toLowerCase())}">${escapeHtml(med.name)}</button>
                `).join('')}
                <button type="button" class="custom-meds-option custom-meds-option-other" data-med-id="" data-search="other">Other…</button>
            </div>
            <div class="custom-meds-modal-who" hidden>
                <input type="text" class="custom-meds-modal-name" placeholder="Medication name" autocomplete="off" aria-label="Medication name">
                <button type="button" class="custom-meds-who-btn" data-who="one"></button>
                <button type="button" class="custom-meds-who-btn" data-who="all"></button>
            </div>
          </div>
        `;
        document.body.appendChild(dialog);

        const title = dialog.querySelector('h3');
        const search = dialog.querySelector('.custom-meds-modal-search');
        const list = dialog.querySelector('.custom-meds-modal-list');
        const cancel = dialog.querySelector('.custom-meds-modal-cancel');
        const who = dialog.querySelector('.custom-meds-modal-who');
        const nameInput = dialog.querySelector('.custom-meds-modal-name');
        let chosenMedId = '';

        const allKittenIds = () =>
            Array.from(document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`)).map(form => form.id);
        const catName = () => document.getElementById(Constants.ID.name(pickerKittenId))?.value.trim() || '';

        // Step 1: pick a med
        const showList = () => {
            title.textContent = catName() ? `Add Medication for ${catName()}` : 'Add Medication';
            cancel.textContent = 'Cancel';
            who.hidden = true;
            search.hidden = list.hidden = false;
        };

        // Step 2 (more than one cat): this cat or all of them. "Other" also asks
        // for the name here, so it isn't typed again for every cat.
        const showWho = () => {
            const isOther = !chosenMedId;
            title.textContent = isOther ? 'Add Other Medication' : `Add ${displayName({ medId: chosenMedId })}`;
            cancel.textContent = 'Back';
            search.hidden = list.hidden = true;
            who.hidden = false;
            nameInput.hidden = !isOther;
            nameInput.value = '';
            who.querySelector('[data-who="one"]').textContent = catName() ? `Just ${catName()}` : 'Just this cat';
            who.querySelector('[data-who="all"]').textContent = `All ${allKittenIds().length} cats`;
            if (isOther) nameInput.focus();
        };

        const add = (kittenIds, name = '') => {
            const currentId = pickerKittenId;
            const medId = chosenMedId;
            dialog.dataset.added = '1';
            dialog.close();
            let currentRow = null;
            kittenIds.forEach(kittenId => {
                // Adding to all: a cat that already has this med keeps its own entry
                if (kittenIds.length > 1 && medId && read(kittenId).some(entry => entry.medId === medId)) return;
                const row = addRow(kittenId, { medId, name });
                if (kittenId === currentId) currentRow = row;
                changed(kittenId);
            });
            if (currentRow && !medId) {
                currentRow.querySelector(name ? '.custom-med-dose-input' : '.custom-med-name-input')?.focus();
            }
        };

        const filter = () => {
            const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
            list.querySelectorAll('.custom-meds-option').forEach(btn => {
                const haystack = btn.dataset.search || '';
                // "Other…" stays visible so there's always a way to add something
                const match = btn.classList.contains('custom-meds-option-other')
                    || terms.every(term => haystack.includes(term));
                btn.hidden = !match;
            });
        };

        cancel.addEventListener('click', () => {
            if (who.hidden) dialog.close();
            else showList();
        });
        // Tapping the dimmed area outside the box closes it
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) dialog.close();
        });
        dialog.addEventListener('close', () => {
            if (dialog.open) return; // already reopened (this event fires a moment late)
            const addBtn = pickerKittenId && document.getElementById(`${pickerKittenId}-custom-meds-add`);
            pickerKittenId = null;
            if (addBtn && !dialog.dataset.added) addBtn.focus();
        });
        search.addEventListener('input', filter);

        list.addEventListener('click', (e) => {
            const btn = e.target.closest('.custom-meds-option');
            if (!btn || !pickerKittenId) return;
            chosenMedId = btn.dataset.medId || '';
            if (allKittenIds().length > 1) showWho();
            else add([pickerKittenId]);
        });

        who.addEventListener('click', (e) => {
            const btn = e.target.closest('.custom-meds-who-btn');
            if (!btn || !pickerKittenId) return;
            add(btn.dataset.who === 'all' ? allKittenIds() : [pickerKittenId], nameInput.value.trim());
        });

        picker = {
            open(kittenId) {
                pickerKittenId = kittenId;
                delete dialog.dataset.added;
                showList();
                search.value = '';
                filter();
                list.scrollTop = 0;
                dialog.showModal();
                search.focus();
            }
        };
        return picker;
    }

    function rowHtml(kittenId, uid, entry) {
        const prefix = `${kittenId}-cm${uid}`;
        const isOther = !entry.medId;
        // Native dropdowns (the phone's own picker) for times per day and days
        const timesOptions = [1, 2, 3].map(n =>
            `<option value="${n}" ${entry.timesPerDay === n ? 'selected' : ''}>${n}/day</option>`
        ).join('');
        const daysOptions = Array.from({ length: MAX_DAYS }, (_, i) => i + 1).map(n =>
            `<option value="${n}" ${entry.days === n ? 'selected' : ''}>${n}d</option>`
        ).join('');

        // "Other" name and dose are one-line textareas so long text wraps
        // onto more lines instead of being cut off (see autoGrow)
        const nameHtml = isOther
            ? `<textarea rows="1" class="custom-med-name-input custom-med-wrap" id="${prefix}-name" placeholder="Name" autocomplete="off">${escapeHtml(entry.name)}</textarea>`
            : `<span class="med-name">${escapeHtml(displayName(entry))}</span>`;

        const trashIcon = `
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.1a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4M6.75 6.5v5M9.25 6.5v5"
                      fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>`;

        const doseHtml = isOther
            ? `<textarea rows="1" class="custom-med-dose-input custom-med-wrap" id="${prefix}-dose-text" placeholder="Dose" autocomplete="off">${escapeHtml(entry.doseText)}</textarea>`
            : `<span class="dose-display" id="${prefix}-dose"></span>`;

        return `
            <div class="medication-row custom-med-row${isOther ? ' is-other' : ''}${entry.enabled ? '' : ' disabled'}" id="${prefix}-row" data-uid="${uid}" data-med-id="${escapeHtml(entry.medId)}">
                <div class="medication-labels">
                    <div class="left">
                        <label class="toggle-switch">
                            <input type="checkbox" id="${prefix}-enabled" ${entry.enabled ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>
                        ${nameHtml}
                    </div>
                    <div class="right">
                        <span class="status-light hidden" id="${prefix}-status-light"></span>
                        ${doseHtml}
                        <button type="button" class="custom-med-remove" id="${prefix}-remove" aria-label="Delete ${escapeHtml(displayName(entry))}" title="Delete">${trashIcon}</button>
                    </div>
                </div>
                <div class="custom-med-warning" id="${prefix}-warning" hidden></div>
                <!-- Same layout as the built-in rows: options on the left, To Do / Done on the right -->
                <div class="medication-choices custom-med-schedule">
                    <div class="custom-med-selects">
                        <select class="custom-med-select" id="${prefix}-times" aria-label="Times per day">${timesOptions}</select>
                        <select class="custom-med-select custom-med-select-days" id="${prefix}-days" aria-label="Days">${daysOptions}</select>
                    </div>
                    <div class="radio-group status-control">
                        <input type="radio" name="${prefix}-status" value="${STATUS_TODO}" id="${prefix}-status-todo" ${entry.status !== STATUS_DONE ? 'checked' : ''}>
                        <label for="${prefix}-status-todo">To Do</label>
                        <input type="radio" name="${prefix}-status" value="${STATUS_DONE}" id="${prefix}-status-done" ${entry.status === STATUS_DONE ? 'checked' : ''} title="First dose given at intake">
                        <label for="${prefix}-status-done">Done</label>
                    </div>
                </div>
            </div>
        `;
    }

    // ==========================================
    // Reading / writing rows
    // ==========================================

    function normalize(entry) {
        const medId = entry && entry.medId && MedsData.byId(entry.medId) ? entry.medId : '';
        const defaults = DEFAULT_SCHEDULES[medId] || { timesPerDay: 1, days: 1 };
        return {
            medId,
            name: medId ? '' : String((entry && entry.name) || ''),
            doseText: medId ? '' : String((entry && entry.doseText) || ''),
            days: clampDays(entry && entry.days != null ? entry.days : defaults.days),
            timesPerDay: clampTimes(entry && entry.timesPerDay != null ? entry.timesPerDay : defaults.timesPerDay),
            status: entry && entry.status === STATUS_DONE ? STATUS_DONE : STATUS_TODO,
            // Switched off = kept on the form but left out of the record, checklist and totals
            enabled: !(entry && entry.enabled === false)
        };
    }

    function readRow(row) {
        const prefix = row.id.replace(/-row$/, '');
        const medId = row.dataset.medId || '';
        const checkedValue = (name) => {
            const el = row.querySelector(`input[name="${name}"]:checked`);
            return el ? el.value : null;
        };
        return {
            medId,
            name: medId ? '' : (document.getElementById(`${prefix}-name`)?.value || ''),
            doseText: medId ? '' : (document.getElementById(`${prefix}-dose-text`)?.value || ''),
            days: clampDays(document.getElementById(`${prefix}-days`)?.value),
            timesPerDay: clampTimes(document.getElementById(`${prefix}-times`)?.value),
            status: checkedValue(`${prefix}-status`) === STATUS_DONE ? STATUS_DONE : STATUS_TODO,
            enabled: document.getElementById(`${prefix}-enabled`)?.checked !== false
        };
    }

    /** Added meds for a cat, in form order. */
    function read(kittenId) {
        const list = document.getElementById(`${kittenId}-custom-meds-list`);
        if (!list) return [];
        return Array.from(list.querySelectorAll('.custom-med-row')).map(readRow);
    }

    /** Called after any change to a row: re-render the form and results, and save. */
    function changed(kittenId, { debounce = false } = {}) {
        const app = window.KittenApp || {};
        updateRows(kittenId);
        if (app.formManager) {
            app.formManager.updateResultDisplay(kittenId);
            if (debounce) app.formManager.debouncedAutoSave();
            else app.formManager.autoSaveFormData();
        }
        if (app.resultsDisplay) app.resultsDisplay.updateResultsAutomatically();
    }

    function bindRow(kittenId, row) {
        const prefix = row.id.replace(/-row$/, '');

        document.getElementById(`${prefix}-remove`)?.addEventListener('click', () => {
            row.remove();
            changed(kittenId);
        });

        row.querySelectorAll('input[type="radio"]').forEach(radio => {
            radio.addEventListener('change', () => changed(kittenId));
        });

        const toggle = document.getElementById(`${prefix}-enabled`);
        toggle?.addEventListener('change', () => {
            row.classList.toggle(Constants.CSS.DISABLED, !toggle.checked);
            changed(kittenId);
        });

        row.querySelectorAll('select').forEach(select => {
            select.addEventListener('change', () => changed(kittenId));
        });

        [`${prefix}-name`, `${prefix}-dose-text`].forEach(id => {
            const input = document.getElementById(id);
            if (!input) return;
            // One line of text that wraps: Enter finishes, pasted line breaks become spaces
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    input.blur();
                }
            });
            input.addEventListener('input', () => {
                if (/[\r\n]/.test(input.value)) input.value = input.value.replace(/\s*[\r\n]+\s*/g, ' ');
                autoGrow(input);
                changed(kittenId, { debounce: true });
            });
            input.addEventListener('blur', () => changed(kittenId));
        });
    }

    /** Fit a wrapping textarea's height to its text. */
    function autoGrow(textarea) {
        textarea.style.height = 'auto';
        // scrollHeight leaves out the border, which border-box height includes
        const border = textarea.offsetHeight - textarea.clientHeight;
        textarea.style.height = `${textarea.scrollHeight + border}px`;
    }

    function autoGrowAll() {
        document.querySelectorAll('.custom-med-wrap').forEach(autoGrow);
    }

    // Wrapping changes with the width (rotating a phone, resizing the window)
    let resizeTimer = null;
    window.addEventListener('load', autoGrowAll); // fonts can change line widths
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(autoGrowAll, 100);
    });

    /** Append a row for one added med. Does not save or re-render results. */
    function addRow(kittenId, entry) {
        const list = document.getElementById(`${kittenId}-custom-meds-list`);
        if (!list) return null;
        const uid = ++uidCounter;
        list.insertAdjacentHTML('beforeend', rowHtml(kittenId, uid, normalize(entry)));
        const row = list.lastElementChild;
        bindRow(kittenId, row);
        row.querySelectorAll('.custom-med-wrap').forEach(autoGrow);
        return row;
    }

    /** Replace a cat's added meds (localStorage / share-link restore, copying). */
    function restore(kittenId, entries) {
        const list = document.getElementById(`${kittenId}-custom-meds-list`);
        if (!list) return;
        list.innerHTML = '';
        (Array.isArray(entries) ? entries : []).forEach(entry => addRow(kittenId, entry));
        updateRows(kittenId);
    }

    /** New cats start with the first cat's added meds, like the built-in settings. */
    function copy(sourceId, targetId) {
        restore(targetId, read(sourceId));
    }

    /** Refresh each row's dose, warning and status light from the current weight. */
    function updateRows(kittenId) {
        const list = document.getElementById(`${kittenId}-custom-meds-list`);
        if (!list) return;
        const weightLb = weightLbFor(kittenId);

        list.querySelectorAll('.custom-med-row').forEach(row => {
            const prefix = row.id.replace(/-row$/, '');
            const entry = readRow(row);
            const dose = computeDose(entry, weightLb);

            const doseEl = document.getElementById(`${prefix}-dose`);
            if (doseEl) {
                // Times per day already shows on the row's buttons, so just the dose here
                doseEl.textContent = weightLb > 0 ? dose.display : '';
            }

            const warningEl = document.getElementById(`${prefix}-warning`);
            const med = entry.medId ? MedsData.byId(entry.medId) : null;
            if (warningEl) {
                warningEl.textContent = med && med.warning ? `⚠ ${med.warning}` : '';
                warningEl.hidden = !(med && med.warning);
            }

            const light = document.getElementById(`${prefix}-status-light`);
            if (light) {
                if (!(weightLb > 0)) {
                    light.className = `${Constants.CSS.STATUS_LIGHT} ${Constants.CSS.HIDDEN}`;
                } else if (dose.isOutOfRange) {
                    light.className = `${Constants.CSS.STATUS_LIGHT} ${Constants.CSS.OUT_OF_RANGE}`;
                } else if (!entry.enabled) {
                    light.className = `${Constants.CSS.STATUS_LIGHT} ${Constants.STATUS.SKIP}`;
                } else {
                    light.className = `${Constants.CSS.STATUS_LIGHT} ${entry.status}`;
                }
                // The dot sits inside the "Other" dose box, so it changes the text width
                const doseInput = document.getElementById(`${prefix}-dose-text`);
                if (doseInput) autoGrow(doseInput);
            }
        });
    }

    // ==========================================
    // Picker
    // ==========================================

    function bind(kittenId) {
        const addBtn = document.getElementById(`${kittenId}-custom-meds-add`);
        if (!addBtn) return;
        addBtn.addEventListener('click', () => getPicker().open(kittenId));
    }

    // ==========================================
    // Results: intake record, checklist, totals
    // ==========================================

    /** Lines for the cat's printed record ("Doses" section). */
    function recordItemsHtml(kittenId, weightLb) {
        // Switched-off meds stay out of the record, like the built-in ones
        return read(kittenId).filter(entry => entry.enabled).map(entry => {
            const dose = computeDose(entry, weightLb);
            const label = escapeHtml(displayName(entry));
            let doseStr = escapeHtml(dose.display || '—');
            if (!dose.isOutOfRange) {
                if (entry.timesPerDay > 1) doseStr += ` ${frequencyText(entry.timesPerDay)}`;
                doseStr += ` × ${entry.days} day${entry.days === 1 ? '' : 's'}`;
            }
            const badge = entry.status === STATUS_DONE
                ? '<span class="med-status med-status-done">First Dose Done</span>'
                : '<span class="med-status med-status-todo">To Do</span>';
            return `
                <div class="result-item">
                    <strong>${label}</strong> <span class="result-item-dose">${doseStr}</span>${badge}
                </div>
            `;
        }).join('');
    }

    /**
     * Doses still to give for one added med (all days × doses per day, minus
     * the one given at intake).
     */
    function remainingDoses(entry) {
        if (!entry.enabled) return 0;
        const total = entry.days * entry.timesPerDay;
        return Math.max(0, total - (entry.status === STATUS_DONE ? 1 : 0));
    }

    /**
     * Add checklist columns for a cat's added meds to its schedule.
     * One column per dose of the day. Uses the same shape as the built-in
     * entries ({dose, days, doneDays}) plus `displayName`/`doseDisplay`, which
     * the checklist renderer uses when present.
     * @param {Object} schedule - The cat's schedule ({medications})
     * @param {Object} kitten - Collected kitten data (with weightLb, customMeds)
     * @param {Function} daysFrom - (numDays, startOffset) → ["M/D/YYYY", …]
     */
    function addToSchedule(schedule, kitten, daysFrom) {
        (kitten.customMeds || []).forEach((entry, index) => {
            const dose = computeDose(entry, kitten.weightLb);
            if (dose.isOutOfRange) return;
            if (remainingDoses(entry) === 0) return; // one-time dose given at intake

            const slots = SLOT_LABELS[entry.timesPerDay] || SLOT_LABELS[1];
            const name = escapeHtml(displayName(entry));
            const intakeDay = daysFrom(1, 0);

            slots.forEach((slotLabel, slot) => {
                const firstDoseGiven = slot === 0 && entry.status === STATUS_DONE;
                schedule.medications[`custom-${index}-${slot}`] = {
                    displayName: name,
                    doseDisplay: escapeHtml(dose.display),
                    // Columns of one med share a header; each gets an "AM"/"PM" label
                    group: `custom-${index}`,
                    slotLabel,
                    dose: dose.amount,
                    // Given at intake: that first box is pre-checked, the rest start tomorrow
                    days: firstDoseGiven ? daysFrom(entry.days - 1, 1) : daysFrom(entry.days, 0),
                    doneDays: firstDoseGiven ? intakeDay : []
                };
            });
        });
    }

    /**
     * Totals to send home, keyed by med, across all cats.
     * Numbers add up (ranges add up at both ends); doses that can't be added
     * (tablet fractions, typed doses, mixed units) fall back to a dose count.
     * @returns {Array<{name: string, display: string}>}
     */
    function dispenseTotals(kittens) {
        const byKey = new Map();

        kittens.forEach(kitten => {
            (kitten.customMeds || []).forEach(entry => {
                const count = remainingDoses(entry);
                if (count === 0) return;
                const dose = computeDose(entry, kitten.weightLb);
                if (dose.isOutOfRange) return;

                const key = entry.medId || `other:${displayName(entry).toLowerCase()}`;
                if (!byKey.has(key)) {
                    byKey.set(key, { name: displayName(entry), unit: dose.unit, sum: 0, lo: 0, hi: 0, count: 0, kind: null });
                }
                const total = byKey.get(key);
                total.count += count;

                const kind = Array.isArray(dose.amount) ? 'range' : (typeof dose.amount === 'number' ? 'number' : 'count');
                if (total.kind === null) total.kind = kind;
                if (total.kind !== kind || total.unit !== dose.unit) total.kind = 'count';

                if (kind === 'number') total.sum += dose.amount * count;
                if (kind === 'range') {
                    total.lo += dose.amount[0] * count;
                    total.hi += dose.amount[1] * count;
                }
            });
        });

        return Array.from(byKey.values()).map(total => {
            const doses = `${total.count} dose${total.count === 1 ? '' : 's'}`;
            let display = doses;
            if (total.kind === 'number') {
                display = `${AppState.formatDose(round2(total.sum))} ${total.unit}`;
            } else if (total.kind === 'range') {
                display = `${AppState.formatDose(round2(total.lo))}–${AppState.formatDose(round2(total.hi))} ${total.unit}`;
            }
            return { name: escapeHtml(total.name), display: escapeHtml(display), doses };
        });
    }

    // ==========================================
    // Share links
    // ==========================================

    /**
     * Encode every cat's added meds for the `m` URL parameter, in form order.
     * Returns '' when no cat has any.
     */
    function encodeForUrl() {
        const forms = document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`);
        const all = Array.from(forms).map(form => read(form.id).map(entry => {
            // 0 = to do, 1 = first dose done; +2 when switched off
            const statusFlag = (entry.status === STATUS_DONE ? 1 : 0) + (entry.enabled ? 0 : 2);
            return entry.medId
                ? [entry.medId, entry.days, entry.timesPerDay, statusFlag]
                : ['', entry.days, entry.timesPerDay, statusFlag, entry.name, entry.doseText];
        }));
        if (!all.some(list => list.length > 0)) return '';
        return JSON.stringify(all);
    }

    /** Decode the `m` parameter into one list of entries per cat (form order). */
    function decodeFromUrl(value) {
        if (!value) return [];
        try {
            const all = JSON.parse(value);
            if (!Array.isArray(all)) return [];
            return all.map(list => (Array.isArray(list) ? list : []).map(item => normalize({
                medId: item[0],
                days: item[1],
                timesPerDay: item[2],
                status: (item[3] & 1) ? STATUS_DONE : STATUS_TODO,
                enabled: !(item[3] & 2),
                name: item[4],
                doseText: item[5]
            })));
        } catch (e) {
            console.warn('Could not read added meds from link:', e);
            return [];
        }
    }

    return Object.freeze({
        renderSection,
        bind,
        read,
        restore,
        copy,
        updateRows,
        recordItemsHtml,
        addToSchedule,
        dispenseTotals,
        encodeForUrl,
        decodeFromUrl,
        // Exposed for tests
        _computeDose: computeDose,
        _remainingDoses: remainingDoses,
        _normalize: normalize
    });
})();

window.CustomMeds = CustomMeds;
