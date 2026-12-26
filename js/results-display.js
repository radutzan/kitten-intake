/**
 * Results Display Module - Foster checklist and dispense summary rendering
 * Separates data preparation from rendering for better testability
 *
 * Pattern:
 *   1. prepareXxxData() - Pure function, returns data object
 *   2. renderXxxHtml() - Pure function, returns HTML/DOM
 *   3. displayXxx() - Orchestrates above and updates DOM
 */

class ResultsDisplay {
    constructor(appState, scheduleManager, doseCalculator) {
        this.appState = appState;
        this.scheduleManager = scheduleManager;
        this.doseCalculator = doseCalculator;
    }

    // ==========================================
    // Main Entry Point
    // ==========================================

    updateResultsAutomatically() {
        // Check if we have any kittens with valid basic data
        const kittenForms = document.querySelectorAll('.kitten-form');

        if (kittenForms.length === 0) {
            this._hideResults();
            return;
        }

        // Check if at least one kitten has weight
        let hasValidKitten = false;
        kittenForms.forEach(form => {
            const kittenId = form.id;
            const weight = parseFloat(document.getElementById(`${kittenId}-weight`).value);
            if (weight > 0) {
                hasValidKitten = true;
            }
        });

        if (!hasValidKitten) {
            this._hideResults();
            return;
        }

        // We have at least one valid kitten, update results
        try {
            const results = this._buildResults();

            if (results) {
                this.displayFosterChecklist(results.kittens, results.schedules);
                this.displayDispenseSummary(results.kittens);
                this._updateChecklistStartInput(results.schedules);

                document.getElementById(Constants.ELEMENTS.RESULTS_SECTION).style.display = 'block';
            } else {
                this._hideResults();
            }

            this.updateHeaderButtons();
        } catch (error) {
            console.error('Error updating results:', error);
            this._hideResults();
        }
    }

    _hideResults() {
        document.getElementById(Constants.ELEMENTS.RESULTS_SECTION).style.display = 'none';
        this.updateHeaderButtons();
    }

    /**
     * Collect weighed kittens with doses and their schedules
     * @param {Set<string>} [kittenIds] - Limit to these kittens (all when omitted)
     * @returns {{kittens: Array, schedules: Array}|null} null when no kitten has a weight
     */
    _buildResults(kittenIds = null) {
        const kittens = this.appState.collectKittenData()
            .filter(kitten => !kittenIds || kittenIds.has(kitten.id))
            .map(kitten => this.doseCalculator.addDosesToKitten(kitten))
            .filter(kitten => kitten.weightGrams > 0);

        if (kittens.length === 0) return null;
        const schedules = this.scheduleManager.generateSchedule(kittens);
        this.scheduleManager.shiftToStart(schedules, AppState.getChecklistStart());
        return { kittens, schedules };
    }

    /** Show the checklist's actual first day in the "Start on" picker. */
    _updateChecklistStartInput(schedules) {
        const input = document.getElementById('checklist-start-date');
        if (!input) return;
        const days = this.scheduleManager.getAllScheduleDays(schedules);
        input.value = days.length ? AppState.dayToISO(days[0]) : '';
        input.disabled = days.length === 0;
    }

    /**
     * Render the checklist for a subset of cats into the print-only section.
     * Kept apart from the on-screen results so nothing has to be restored after
     * printing (iOS Safari doesn't reliably fire afterprint).
     * @param {Set<string>} kittenIds - Cats to include
     */
    renderPrintSubset(kittenIds) {
        const section = document.getElementById('print-subset-section');
        const results = this._buildResults(kittenIds);

        section.classList.toggle('empty', !results);
        if (!results) return;

        this.displayFosterChecklist(results.kittens, results.schedules,
            document.getElementById('print-foster-checklist-content'));
    }

    // ==========================================
    // Dispense Summary - Data Preparation
    // ==========================================

    /**
     * Prepare dispense summary data from kittens
     * Pure function - no DOM access
     * @param {Array} kittens - Array of kitten objects with doses
     * @returns {Object} Totals object with medication amounts
     */
    prepareDispenseSummaryData(kittens) {
        const totals = {
            panacur: 0,
            ponazuril: 0,
            revolution: 0,
            advantage: 0,
            drontal: 0,   // tablet dose count
            droncit: 0,   // mL
            nexgard: 0,   // mL
            capstar: 0,
            pyrantel: 0
        };

        const outOfRangeString = Constants.MESSAGES.OUT_OF_RANGE;

        kittens.forEach(kitten => {
            const remaining = this.scheduleManager.calculateRemainingMedications(kitten);

            // Add to totals
            totals.panacur += remaining.panacur.total;
            totals.ponazuril += remaining.ponazuril.total;

            if (kitten.topical === Constants.TOPICAL.REVOLUTION && kitten.doses.topical !== outOfRangeString) {
                totals.revolution += remaining.topical.amount;
            }
            if (kitten.topical === Constants.TOPICAL.ADVANTAGE && kitten.doses.topical !== outOfRangeString) {
                totals.advantage += remaining.topical.amount;
            }
            if (kitten.doses.drontal !== outOfRangeString) {
                if (kitten.drontalType === 'drontal') {
                    totals.drontal += remaining.drontal.amount;
                } else {
                    totals.droncit += remaining.drontal.amount * kitten.doses.drontal;
                }
            }
            if (remaining.nexgard) {
                totals.nexgard += remaining.nexgard.amount;
            }
            if (remaining.capstar) {
                totals.capstar += remaining.capstar.amount;
            }
            if (remaining.pyrantel) {
                totals.pyrantel += remaining.pyrantel.amount;
            }
        });

        return totals;
    }

    // ==========================================
    // Dispense Summary - HTML Rendering
    // ==========================================

    /**
     * Render dispense summary HTML from prepared data
     * Pure function - returns HTML string
     * @param {Object} totals - Totals object from prepareDispenseSummaryData
     * @returns {string} HTML string
     */
    renderDispenseSummaryHtml(totals) {
        const items = [];

        // Render in Constants.MEDICATIONS order (matches form)
        Constants.MEDICATIONS.forEach(med => {
            if (med === 'flea') {
                // Flea has two sub-types: revolution and advantage
                if (totals.revolution > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Revolution</span>
                            <strong>${AppState.formatDose(totals.revolution)} mL</strong>
                        </div>
                    `);
                }
                if (totals.advantage > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Advantage II</span>
                            <strong>${AppState.formatDose(totals.advantage)} mL</strong>
                        </div>
                    `);
                }
            } else if (med === 'capstar') {
                if (totals.capstar > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Capstar</span>
                            <strong>${totals.capstar} tablet(s)</strong>
                        </div>
                    `);
                }
            } else if (med === 'panacur') {
                if (totals.panacur > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Panacur</span>
                            <strong>${AppState.formatDose(totals.panacur)} mL</strong>
                        </div>
                    `);
                }
            } else if (med === 'ponazuril') {
                if (totals.ponazuril > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Ponazuril</span>
                            <strong>${AppState.formatDose(totals.ponazuril)} mL</strong>
                        </div>
                    `);
                }
            } else if (med === 'drontal') {
                // Droncit/Drontal split by selected form per kitten
                if (totals.droncit > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Droncit</span>
                            <strong>${AppState.formatDose(totals.droncit)} mL</strong>
                        </div>
                    `);
                }
                if (totals.drontal > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Drontal</span>
                            <strong>${totals.drontal} tablet(s)</strong>
                        </div>
                    `);
                }
            } else if (med === 'nexgard') {
                if (totals.nexgard > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>NexGard Combo</span>
                            <strong>${AppState.formatDose(totals.nexgard)} mL</strong>
                        </div>
                    `);
                }
            } else if (med === 'pyrantel') {
                if (totals.pyrantel > 0) {
                    items.push(`
                        <div class="total-item">
                            <span>Pyrantel</span>
                            <strong>${AppState.formatDose(totals.pyrantel)} mL</strong>
                        </div>
                    `);
                }
            }
        });

        return items.join('');
    }

    // ==========================================
    // Dispense Summary - DOM Update
    // ==========================================

    /**
     * Display dispense summary - orchestrates data prep, rendering, and DOM update
     * @param {Array} kittens - Array of kitten objects
     */
    displayDispenseSummary(kittens) {
        const container = document.getElementById(Constants.ELEMENTS.DISPENSE_SUMMARY_CONTENT);

        // Step 1: Prepare data
        const totals = this.prepareDispenseSummaryData(kittens);

        // Step 2: Render HTML
        let html = this.renderDispenseSummaryHtml(totals);

        // Medications added with "+ Add Medication"
        if (window.CustomMeds) {
            html += CustomMeds.dispenseTotals(kittens).map(total => `
                <div class="total-item">
                    <span>${total.name}</span>
                    <strong>${total.display}</strong>
                </div>
            `).join('');
        }

        // Step 3: Update DOM
        container.innerHTML = '';
        const aggregateSection = document.createElement('div');
        aggregateSection.className = 'med-totals';
        aggregateSection.innerHTML = html;
        container.appendChild(aggregateSection);
    }

    // ==========================================
    // Foster Checklist - Data Preparation
    // ==========================================

    /**
     * Prepare foster checklist data
     * Pure function - no DOM access
     * @param {Array} kittens - Array of kitten objects
     * @param {Array} schedules - Array of schedule objects
     * @returns {Object} Checklist data structure
     */
    prepareFosterChecklistData(kittens, schedules) {
        // Get all unique dates across all schedules
        const allDays = this.scheduleManager.getAllScheduleDays(schedules, true);

        // Build kitten header data
        const kittenHeaders = kittens
            .map(kitten => {
                const schedule = schedules.find(s => s.kittenId === kitten.id);
                const medications = Object.entries(schedule.medications).map(([medType, medData]) => ({
                    type: medType,
                    name: this._getMedicationDisplayName(medType, medData),
                    dose: this._getMedicationDoseDisplay(medType, medData),
                    // Several doses a day: columns sharing a group
                    // get one name/dose header with "AM"/"PM" labels beneath
                    group: medData.group || null,
                    slotLabel: medData.slotLabel || ''
                }));

                const displayName = kitten.name || 'Unnamed Kitten';
                const nameWithSex = AppState.formatKittenLabel(displayName, kitten.sex, kitten.hair);

                return {
                    id: kitten.id,
                    name: nameWithSex,
                    weightGrams: kitten.weightGrams,
                    weightLb: kitten.weightLb,
                    medications,
                    hasMedications: medications.length > 0
                };
            })
            .filter(k => k.hasMedications);

        const isDone = (medData, day) => (medData.doneDays || []).includes(day);

        // Build row data
        const rows = allDays.map(day => ({
            date: day,
            displayDate: AppState.formatDateForDisplay(day),
            cells: kittenHeaders.flatMap(kitten => {
                const schedule = schedules.find(s => s.kittenId === kitten.id);
                return Object.entries(schedule.medications).map(([medType, medData], index) => ({
                    kittenId: kitten.id,
                    medType,
                    hasCheckbox: medData.days.includes(day) || isDone(medData, day),
                    isDone: isDone(medData, day),
                    isFirstCol: index === 0
                }));
            })
        }));

        return {
            days: allDays,
            kittenHeaders,
            rows,
            isEmpty: allDays.length === 0
        };
    }

    /**
     * Get display name for medication type
     */
    _getMedicationDisplayName(medType, medData) {
        // Added medications carry their own label
        if (medData.displayName) return medData.displayName;
        if (medType === 'topical') {
            return medData.type === 'revolution' ? 'Revolution' : 'Advantage II';
        }
        if (medType === 'drontal') {
            return medData.type === 'drontal' ? 'Drontal' : 'Droncit';
        }
        const names = {
            panacur: 'Panacur',
            ponazuril: 'Ponazuril',
            nexgard: 'NexGard Combo',
            capstar: 'Capstar',
            pyrantel: 'Pyrantel'
        };
        return names[medType] || medType;
    }

    /**
     * Get dose display string for medication
     */
    _getMedicationDoseDisplay(medType, medData) {
        if (medData.doseDisplay !== undefined) return medData.doseDisplay;
        if (medType === 'nexgard') {
            return `${AppState.formatDose(medData.dose)} mL ${AppState.routeTag()}`;
        }
        if (medType === 'pyrantel') {
            return `${AppState.formatDose(medData.dose)} mL`;
        }
        if (medType === 'panacur' || medType === 'ponazuril') {
            return `${AppState.formatDose(medData.dose)} mL`;
        }
        if (medType === 'drontal') {
            return medData.type === 'drontal'
                ? `${medData.dose} tablet(s)`
                : `${AppState.formatDose(medData.dose)} mL`;
        }
        if (medType === 'capstar') {
            return medData.dose;
        }
        if (medType === 'topical') {
            return `${AppState.formatDose(medData.dose)} mL ${AppState.routeTag()}`;
        }
        return '';
    }

    // ==========================================
    // Foster Checklist - HTML Rendering
    // ==========================================

    /**
     * Render foster checklist table from prepared data
     * @param {Object} checklistData - Data from prepareFosterChecklistData
     * @returns {HTMLElement} Table element
     */
    renderFosterChecklistTable(checklistData) {
        if (checklistData.isEmpty) {
            const p = document.createElement('p');
            p.textContent = 'No medications needed for foster care.';
            return p;
        }

        // Split cats into chunks that fit a landscape page so the checklist
        // wraps onto additional tables/pages instead of clipping past the edge.
        // ponytail: 15 cols ≈ the 5 three-med cats that print fully on landscape today; tune if printer margins differ.
        const MAX_MED_COLS_PER_TABLE = 15;
        const chunks = [];
        let current = [];
        let cols = 0;
        checklistData.kittenHeaders.forEach(kitten => {
            const need = kitten.medications.length;
            if (current.length && cols + need > MAX_MED_COLS_PER_TABLE) {
                chunks.push(current);
                current = [];
                cols = 0;
            }
            current.push(kitten);
            cols += need;
        });
        if (current.length) chunks.push(current);

        if (chunks.length === 1) {
            const table = this._buildChecklistTable(checklistData.kittenHeaders, checklistData.rows);
            // A lone cat's few columns look lost stretched across the page
            table.classList.toggle('compact', checklistData.kittenHeaders.length === 1);
            return table;
        }

        const wrapper = document.createElement('div');
        chunks.forEach(chunk => {
            const ids = new Set(chunk.map(k => k.id));
            const rows = checklistData.rows.map(row => ({
                ...row,
                cells: row.cells.filter(cell => ids.has(cell.kittenId))
            }));
            wrapper.appendChild(this._buildChecklistTable(chunk, rows));
        });
        return wrapper;
    }

    /**
     * Build a single checklist table for a subset of cats.
     * @param {Array} kittenHeaders - Kittens to render as column groups
     * @param {Array} rows - Row data with cells already filtered to these kittens
     * @returns {HTMLElement} Table element
     */
    _buildChecklistTable(kittenHeaders, rows) {
        const table = document.createElement('table');
        table.className = 'checklist-table';

        // Build header
        const thead = document.createElement('thead');
        const headerRow1 = document.createElement('tr');
        const headerRow2 = document.createElement('tr');
        // Third row for "AM"/"PM" labels, only when a med is given more than once a day
        const hasSlots = kittenHeaders.some(k => k.medications.some(med => med.slotLabel));
        const headerRow3 = hasSlots ? document.createElement('tr') : null;

        // Date column header
        const dateHeader = document.createElement('th');
        dateHeader.rowSpan = hasSlots ? 3 : 2;
        dateHeader.className = 'date-col';
        headerRow1.appendChild(dateHeader);

        // Kitten headers
        kittenHeaders.forEach(kitten => {
            const kittenHeader = document.createElement('th');
            kittenHeader.colSpan = kitten.medications.length;
            kittenHeader.className = 'kitten-header';
            kittenHeader.innerHTML = `<strong>${kitten.name}</strong> <span>${AppState.formatNumber(kitten.weightGrams)} g (${AppState.formatNumber(kitten.weightLb, 2)} lb)</span>`;
            headerRow1.appendChild(kittenHeader);

            // Medication sub-headers
            if (!hasSlots) {
                kitten.medications.forEach((med, index) => {
                    const medHeader = document.createElement('th');
                    medHeader.className = index === 0 ? 'med-header first-kitten-col' : 'med-header';
                    medHeader.innerHTML = `${med.name}<br><small>${med.dose}</small>`;
                    headerRow2.appendChild(medHeader);
                });
                return;
            }

            // With dose-time labels: a med given several times a day gets one
            // header across its columns plus a label per column in the third row;
            // other meds' headers span both rows.
            let index = 0;
            while (index < kitten.medications.length) {
                const med = kitten.medications[index];
                let span = 1;
                if (med.group) {
                    while (index + span < kitten.medications.length &&
                           kitten.medications[index + span].group === med.group) {
                        span++;
                    }
                }

                const medHeader = document.createElement('th');
                medHeader.className = index === 0 ? 'med-header first-kitten-col' : 'med-header';
                medHeader.innerHTML = `${med.name}<br><small>${med.dose}</small>`;

                if (med.slotLabel) {
                    medHeader.colSpan = span;
                    kitten.medications.slice(index, index + span).forEach((slot, slotIndex) => {
                        const slotHeader = document.createElement('th');
                        slotHeader.className = index === 0 && slotIndex === 0
                            ? 'med-header slot-header first-kitten-col'
                            : 'med-header slot-header';
                        slotHeader.textContent = slot.slotLabel;
                        headerRow3.appendChild(slotHeader);
                    });
                } else {
                    medHeader.rowSpan = 2;
                }

                headerRow2.appendChild(medHeader);
                index += span;
            }
        });

        thead.appendChild(headerRow1);
        thead.appendChild(headerRow2);
        if (headerRow3) thead.appendChild(headerRow3);
        table.appendChild(thead);

        // Build body
        const tbody = document.createElement('tbody');
        rows.forEach(row => {
            const tr = document.createElement('tr');

            // Date cell
            const dateCell = document.createElement('td');
            dateCell.className = 'date-col';
            dateCell.textContent = row.displayDate;
            tr.appendChild(dateCell);

            // Medication cells
            row.cells.forEach(cell => {
                const td = document.createElement('td');
                if (cell.isFirstCol) {
                    td.className = 'first-kitten-col';
                }

                if (cell.hasCheckbox) {
                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.name = `${cell.kittenId}-${cell.medType}-${row.date}`;
                    if (cell.isDone) {
                        // Given at intake: print as already checked
                        checkbox.checked = true;
                        checkbox.disabled = true;
                        checkbox.title = 'Given at intake';
                    }
                    td.appendChild(checkbox);
                } else {
                    td.innerHTML = '—';
                }

                tr.appendChild(td);
            });

            tbody.appendChild(tr);
        });

        table.appendChild(tbody);
        return table;
    }

    // ==========================================
    // Foster Checklist - DOM Update
    // ==========================================

    /**
     * Display foster checklist - orchestrates data prep, rendering, and DOM update
     * @param {Array} kittens - Array of kitten objects
     * @param {Array} schedules - Array of schedule objects
     * @param {HTMLElement} [container] - Target element (on-screen checklist when omitted)
     */
    displayFosterChecklist(kittens, schedules, container = document.getElementById(Constants.ELEMENTS.FOSTER_CHECKLIST_CONTENT)) {
        // Step 1: Prepare data
        const checklistData = this.prepareFosterChecklistData(kittens, schedules);

        // Step 2: Render table
        const table = this.renderFosterChecklistTable(checklistData);

        // Step 3: Update DOM
        container.innerHTML = '';
        container.appendChild(table);
    }

    // ==========================================
    // Header Buttons
    // ==========================================

    updateHeaderButtons() {
        const resultsSection = document.getElementById(Constants.ELEMENTS.RESULTS_SECTION);
        const kittens = this.appState.getKittens();
        const hasResults = resultsSection && resultsSection.style.display !== 'none' && kittens.length > 0;

        const printChecklistBtn = document.getElementById('print-checklist-btn');
        const printDosagesBtn = document.getElementById('print-dosages-btn');

        if (printChecklistBtn) {
            printChecklistBtn.disabled = !hasResults;
            printChecklistBtn.style.opacity = hasResults ? '1' : '0.5';
        }

        if (printDosagesBtn) {
            printDosagesBtn.disabled = !hasResults;
            printDosagesBtn.style.opacity = hasResults ? '1' : '0.5';
        }
    }

    // ==========================================
    // Legacy / Compatibility
    // ==========================================

    /**
     * Legacy function - kept for compatibility
     */
    calculateAndDisplay() {
        this.updateResultsAutomatically();
    }
}

// Export to global namespace
window.ResultsDisplay = ResultsDisplay;
