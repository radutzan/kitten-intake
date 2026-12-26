/**
 * Form Manager Module - Orchestrates form creation, validation, and event handling
 * Delegates to specialized modules: FormPagination, FormTemplate, FormRenderer, FormValidator
 */

class FormManager {
    /**
     * @param {AppState} appState - Reference to the app state
     * @param {DoseCalculator} doseCalculator - Reference to the dose calculator
     */
    constructor(appState, doseCalculator) {
        this.appState = appState;
        this.doseCalculator = doseCalculator;

        // Initialize sub-modules
        this.pagination = new FormPagination();
        this.renderer = new FormRenderer(appState, doseCalculator);
        this.validator = new FormValidator();

        // Initialize pagination (scroll listeners, etc.)
        this.pagination.init();
    }

    // ==========================================
    // Delegate Properties (for backward compatibility)
    // ==========================================

    get currentPageIndex() {
        return this.pagination.getCurrentPageIndex();
    }

    set currentPageIndex(value) {
        this.pagination.setCurrentPageIndex(value);
    }

    // ==========================================
    // Auto-save Methods
    // ==========================================

    /**
     * Auto-save form data immediately
     */
    autoSaveFormData() {
        if (window.localStorageManager) {
            localStorageManager.saveFormData();
        }
        // Update URL in real-time for instant sharing
        if (window.KittenApp && window.KittenApp.urlStateManager) {
            window.KittenApp.urlStateManager.updateUrlRealtime();
        }
    }

    /**
     * Debounced auto-save for input events (500ms delay)
     * Reduces localStorage writes during rapid typing
     */
    debouncedAutoSave() {
        if (window.localStorageManager) {
            localStorageManager.debouncedSave();
        }
    }

    // ==========================================
    // Pagination Delegates
    // ==========================================

    setupScrollListener() {
        this.pagination.setupScrollListener();
    }

    setupDotsOverflowListeners() {
        this.pagination.setupDotsOverflowListeners();
    }

    updatePaginationDots() {
        this.pagination.updatePaginationDots();
    }

    updateDotsOverflow() {
        this.pagination.updateDotsOverflow();
    }

    scrollToPage(index) {
        this.pagination.scrollToPage(index);
    }

    updateActiveDotFromScroll() {
        this.pagination.updateActiveDotFromScroll();
    }

    updateActiveDot() {
        this.pagination.updateActiveDot();
    }

    // ==========================================
    // Renderer Delegates
    // ==========================================

    updateWeightDisplay(kittenId) {
        this.renderer.updateWeightDisplay(kittenId);
    }

    updateMedicationRowState(kittenId, medType) {
        this.renderer.updateMedicationRowState(kittenId, medType);
    }

    updateStatusLight(kittenId, medType) {
        this.renderer.updateStatusLight(kittenId, medType);
    }

    updateRingwormStatusLight(kittenId) {
        this.renderer.updateRingwormStatusLight(kittenId);
    }

    updateFvrcpStatusLight(kittenId) {
        this.renderer.updateFvrcpStatusLight(kittenId);
    }

    updateAllStatusLights(kittenId) {
        this.renderer.updateAllStatusLights(kittenId);
    }

    getMedicationStatus(kittenId, medType) {
        return this.renderer.getMedicationStatus(kittenId, medType);
    }

    updateResultDisplay(kittenId) {
        this.renderer.updateResultDisplay(kittenId);
    }

    // ==========================================
    // Validator Delegates
    // ==========================================

    validateField(kittenId, fieldName) {
        return this.validator.validateField(kittenId, fieldName);
    }

    validateAllKittens() {
        return this.validator.validateAllKittens();
    }

    // ==========================================
    // Template Delegate
    // ==========================================

    generateKittenFormHTML(kittenId, kittenNumber) {
        return FormTemplate.generate(kittenId, kittenNumber);
    }

    // ==========================================
    // State Management (Data Flow Inversion)
    // ==========================================

    /**
     * Update a kitten's data in AppState from form input
     * This is the first step in "State → DOM" data flow
     * @param {string} kittenId - The kitten ID
     * @param {Object} updates - Field updates to apply
     */
    updateKittenState(kittenId, updates) {
        // Ensure kitten exists in state (create if needed)
        if (!this.appState.hasKitten(kittenId)) {
            this.appState.addKitten({ id: kittenId });
        }

        // Update state with new values
        const changedFields = this.appState.updateKitten(kittenId, updates);

        // Return changed fields for selective rendering
        return changedFields;
    }

    /**
     * Read current form values and sync to state
     * Used to initialize state from existing DOM (e.g., localStorage restore)
     * @param {string} kittenId - The kitten ID
     */
    syncFormToState(kittenId) {
        const nameInput = document.getElementById(Constants.ID.name(kittenId));
        const weightInput = document.getElementById(Constants.ID.weight(kittenId));

        const microchipInput = document.getElementById(Constants.ID.microchip(kittenId));

        const updates = {
            name: nameInput ? nameInput.value.trim() : '',
            microchip: microchipInput ? microchipInput.value.trim() : '',
            weightGrams: weightInput ? parseFloat(weightInput.value) || 0 : 0
        };

        // Get topical selection
        const topicalRadios = document.querySelectorAll(`input[name="${Constants.ID.topicalName(kittenId)}"]`);
        topicalRadios.forEach(radio => {
            if (radio.checked) updates.topical = radio.value;
        });

        // Get dewormer type (Droncit injectable / Drontal tablet)
        const drontalTypeRadios = document.querySelectorAll(`input[name="${Constants.ID.drontalTypeName(kittenId)}"]`);
        drontalTypeRadios.forEach(radio => {
            if (radio.checked) updates.drontalType = radio.value;
        });

        // Get regimen days
        const panacurRadios = document.querySelectorAll(`input[name="${Constants.ID.panacurName(kittenId)}"]`);
        panacurRadios.forEach(radio => {
            if (radio.checked) updates.panacurDays = parseInt(radio.value);
        });

        const ponazurilRadios = document.querySelectorAll(`input[name="${Constants.ID.ponazurilName(kittenId)}"]`);
        ponazurilRadios.forEach(radio => {
            if (radio.checked) updates.ponazurilDays = parseInt(radio.value);
        });

        // Get sex
        const sexRadios = document.querySelectorAll(`input[name="${Constants.ID.sexName(kittenId)}"]`);
        sexRadios.forEach(radio => {
            if (radio.checked) updates.sex = radio.value;
        });

        // Get hair length
        const hairRadio = document.querySelector(`input[name="${Constants.ID.hairName(kittenId)}"]:checked`);
        if (hairRadio) updates.hair = hairRadio.value;

        // Get ringworm status
        const ringwormRadios = document.querySelectorAll(`input[name="${Constants.ID.ringwormName(kittenId)}"]`);
        ringwormRadios.forEach(radio => {
            if (radio.checked) updates.ringwormStatus = radio.value;
        });

        // Get FVRCP status
        const fvrcpRadios = document.querySelectorAll(`input[name="${Constants.ID.fvrcpName(kittenId)}"]`);
        fvrcpRadios.forEach(radio => {
            if (radio.checked) updates.fvrcpStatus = radio.value;
        });

        // Get medication enabled states
        const medicationEnabled = {};
        Constants.MEDICATIONS.forEach(med => {
            const toggle = document.getElementById(Constants.ID.medEnabled(kittenId, med));
            medicationEnabled[med] = toggle ? toggle.checked : true;
        });
        updates.medicationEnabled = medicationEnabled;

        // Get medication statuses
        const medicationStatus = {};
        Constants.MEDICATIONS.forEach(med => {
            const toggle = document.getElementById(Constants.ID.medEnabled(kittenId, med));
            if (toggle && !toggle.checked) {
                medicationStatus[med] = Constants.STATUS.SKIP;
            } else {
                const statusRadios = document.querySelectorAll(`input[name="${Constants.ID.medStatusName(kittenId, med)}"]`);
                statusRadios.forEach(radio => {
                    if (radio.checked) medicationStatus[med] = radio.value;
                });
            }
        });
        updates.medicationStatus = medicationStatus;

        this.updateKittenState(kittenId, updates);
    }

    // ==========================================
    // Event Binding (Unified)
    // ==========================================

    /**
     * Bind all event listeners for a kitten form
     * This is the SINGLE SOURCE OF TRUTH for event binding
     * Called by both addKitten() and localStorage restore
     * @param {string} kittenId - The kitten form ID
     */
    bindKittenFormEvents(kittenId) {
        this.bindWeightEvents(kittenId);
        this.bindWeightUnitEvents(kittenId);
        this.bindMedicationToggleEvents(kittenId);
        this.bindMedicationStatusEvents(kittenId);
        this.bindTopicalEvents(kittenId);
        this.bindDrontalTypeEvents(kittenId);
        this.bindRegimenEvents(kittenId);
        this.bindSexEvents(kittenId);
        this.bindHairEvents(kittenId);
        this.bindRingwormEvents(kittenId);
        this.bindFvrcpEvents(kittenId);
        this.bindNameEvents(kittenId);
        this.bindMicrochipEvents(kittenId);
        if (window.CustomMeds) CustomMeds.bind(kittenId);

        // Initialize state from current form values
        this.syncFormToState(kittenId);
        this.updateDrontalLabel(kittenId);
        this.updatePyrantelAvailability(kittenId);
    }

    /**
     * Weight input events (filtering, display updates)
     * Data flow: Input → Filter → State → Render
     */
    bindWeightEvents(kittenId) {
        const entryInput = document.getElementById(Constants.ID.weightEntry(kittenId));
        if (!entryInput) return;

        // Filter input to allow only numbers and periods
        entryInput.addEventListener('input', (e) => {
            const filteredValue = e.target.value.replace(/[^0-9.]/g, '');
            const parts = filteredValue.split('.');
            e.target.value = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : filteredValue;
            this.commitWeightEntry(kittenId);
            this.debouncedAutoSave();
        });

        // Prevent pasting invalid characters
        entryInput.addEventListener('paste', (e) => {
            e.preventDefault();
            const paste = (e.clipboardData || window.clipboardData).getData('text');
            const filteredPaste = paste.replace(/[^0-9.]/g, '');
            const parts = filteredPaste.split('.');
            entryInput.value = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : filteredPaste;
            this.commitWeightEntry(kittenId);
            this.autoSaveFormData();
        });

        // On blur, a weight that isn't above zero ("0", "0.0", ".") is simply
        // cleared so the field shows its placeholder again — no error message.
        entryInput.addEventListener('blur', () => {
            if (entryInput.value && !(parseFloat(entryInput.value) > 0)) {
                entryInput.value = '';
                this.commitWeightEntry(kittenId);
            }
            if (window.KittenApp && window.KittenApp.resultsDisplay) {
                window.KittenApp.resultsDisplay.updateResultsAutomatically();
            }
            this.autoSaveFormData();
        });
    }

    /**
     * Recompute the canonical grams value from the entry field's current
     * text and selected unit, then render. Shared by typing and unit-toggle
     * changes (toggling re-interprets the same number, it never rewrites it).
     * @param {string} kittenId - The kitten ID
     */
    commitWeightEntry(kittenId) {
        const weightInput = document.getElementById(Constants.ID.weight(kittenId));
        const entryInput = document.getElementById(Constants.ID.weightEntry(kittenId));
        if (!weightInput || !entryInput) return;

        const enteredAmount = parseFloat(entryInput.value) || 0;
        const weightGrams = this.getWeightUnit(kittenId) === Constants.WEIGHT_UNIT.LB
            ? Math.round(AppState.convertToGrams(enteredAmount))
            : enteredAmount;
        weightInput.value = weightGrams;

        // Update state first (State as source of truth)
        this.updateKittenState(kittenId, {
            weightGrams,
            weightLb: AppState.convertToPounds(weightGrams)
        });

        // Then render from state
        this.renderer.updateWeightDisplay(kittenId);
        this.renderer.updateResultDisplay(kittenId);
        this.renderer.updateAllStatusLights(kittenId);
        if (window.KittenApp && window.KittenApp.resultsDisplay) {
            window.KittenApp.resultsDisplay.updateResultsAutomatically();
        }
    }

    /**
     * Weight unit toggle events (grams / pounds) — reinterprets the entry
     * field's existing number under the new unit; the typed value itself
     * never changes.
     * Data flow: Toggle → Reinterpret entry value → State → Render
     */
    bindWeightUnitEvents(kittenId) {
        const unitRadios = document.querySelectorAll(`input[name="${Constants.ID.weightUnitName(kittenId)}"]`);
        unitRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.commitWeightEntry(kittenId);
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Get the currently selected weight entry unit for a kitten
     * @param {string} kittenId - The kitten ID
     * @returns {string} 'g' or 'lb'
     */
    getWeightUnit(kittenId) {
        const checked = document.querySelector(`input[name="${Constants.ID.weightUnitName(kittenId)}"]:checked`);
        return checked ? checked.value : Constants.WEIGHT_UNIT.GRAMS;
    }

    /**
     * Medication toggle switch events (enable/disable)
     * Data flow: Toggle → State → Render
     */
    bindMedicationToggleEvents(kittenId) {
        Constants.MEDICATIONS.forEach(med => {
            const toggleCheckbox = document.getElementById(Constants.ID.medEnabled(kittenId, med));
            if (toggleCheckbox) {
                toggleCheckbox.addEventListener('change', () => {
                    // Update state first - get current enabled states and medication status
                    const kitten = this.appState.getKitten(kittenId) || {};
                    const medicationEnabled = { ...(kitten.medicationEnabled || {}) };
                    const medicationStatus = { ...(kitten.medicationStatus || {}) };

                    medicationEnabled[med] = toggleCheckbox.checked;
                    medicationStatus[med] = toggleCheckbox.checked
                        ? (medicationStatus[med] === Constants.STATUS.SKIP ? Constants.STATUS.TODO : medicationStatus[med])
                        : Constants.STATUS.SKIP;

                    this.updateKittenState(kittenId, { medicationEnabled, medicationStatus });

                    // Then render
                    this.renderer.updateMedicationRowState(kittenId, med);
                    this.renderer.updateStatusLight(kittenId, med);
                    if (med === 'drontal') {
                        this.updatePyrantelAvailability(kittenId);
                    }
                    if (toggleCheckbox.checked) {
                        this.deselectConflictingMeds(kittenId, med);
                    }
                    this.renderer.updateResultDisplay(kittenId);
                    if (window.KittenApp && window.KittenApp.resultsDisplay) {
                        window.KittenApp.resultsDisplay.updateResultsAutomatically();
                    }
                    this.autoSaveFormData();
                });
            }
        });
    }

    /**
     * NexGard Combo already covers fleas and tapeworms, so it is never given
     * alongside Flea Med or Praziquantel. Enabling one side unchecks the other.
     */
    deselectConflictingMeds(kittenId, med) {
        const conflicts = {
            nexgard: ['flea', 'drontal'],
            flea: ['nexgard'],
            drontal: ['nexgard']
        };
        (conflicts[med] || []).forEach(other => {
            const otherToggle = document.getElementById(Constants.ID.medEnabled(kittenId, other));
            if (otherToggle && otherToggle.checked) {
                // Uncheck via a change event so existing handlers sync state,
                // status lights, results, and auto-save.
                otherToggle.checked = false;
                otherToggle.dispatchEvent(new Event('change'));
            }
        });
    }

    /**
     * Medication status radio events (To Do / Delay / Done)
     * Data flow: Radio → State → Render
     */
    bindMedicationStatusEvents(kittenId) {
        Constants.MEDICATIONS.forEach(med => {
            const statusRadios = document.querySelectorAll(`input[name="${Constants.ID.medStatusName(kittenId, med)}"]`);
            statusRadios.forEach(radio => {
                radio.addEventListener('change', () => {
                    // Update state first
                    const kitten = this.appState.getKitten(kittenId) || {};
                    const medicationStatus = { ...(kitten.medicationStatus || {}) };
                    medicationStatus[med] = radio.value;

                    this.updateKittenState(kittenId, { medicationStatus });

                    // Then render
                    this.renderer.updateStatusLight(kittenId, med);
                    this.renderer.updateResultDisplay(kittenId);
                    if (window.KittenApp && window.KittenApp.resultsDisplay) {
                        window.KittenApp.resultsDisplay.updateResultsAutomatically();
                    }
                    this.autoSaveFormData();
                });
            });
        });
    }

    /**
     * Topical type events (Revolution / Advantage)
     * Data flow: Radio → State → Render
     */
    bindTopicalEvents(kittenId) {
        const topicalRadios = document.querySelectorAll(`input[name="${Constants.ID.topicalName(kittenId)}"]`);
        topicalRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                // Update state first
                this.updateKittenState(kittenId, { topical: radio.value });

                // Then render
                this.renderer.updateResultDisplay(kittenId);
                this.renderer.updateStatusLight(kittenId, 'flea');
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Dewormer type events (Droncit injectable / Drontal tablet)
     * Data flow: Radio → State → Render
     */
    bindDrontalTypeEvents(kittenId) {
        const typeRadios = document.querySelectorAll(`input[name="${Constants.ID.drontalTypeName(kittenId)}"]`);
        typeRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                // Update state first
                this.updateKittenState(kittenId, { drontalType: radio.value });

                // Then render
                this.updateDrontalLabel(kittenId);
                this.updatePyrantelAvailability(kittenId);
                this.renderer.updateStatusLight(kittenId, 'drontal');
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Update the dewormer row label to name the active ingredient(s):
     * Droncit is praziquantel only, Drontal tablets add pyrantel pamoate.
     */
    updateDrontalLabel(kittenId) {
        const label = document.getElementById(Constants.ID.drontalLabel(kittenId));
        if (!label) return;

        const drontalType = document.querySelector(`input[name="${Constants.ID.drontalTypeName(kittenId)}"]:checked`)?.value
            || Constants.DRONTAL_TYPE.DRONCIT;
        label.textContent = drontalType === Constants.DRONTAL_TYPE.DRONTAL
            ? 'Praziquantel + Pyrantel'
            : 'Praziquantel';
    }

    /**
     * Enable/disable the Pyrantel row based on the dewormer selection.
     * Drontal tablets already contain Pyrantel, so the two are never given
     * together — lock Pyrantel out while Drontal (tablet) is active.
     */
    updatePyrantelAvailability(kittenId) {
        const pyrantelToggle = document.getElementById(Constants.ID.medEnabled(kittenId, 'pyrantel'));
        if (!pyrantelToggle) return;

        const drontalToggle = document.getElementById(Constants.ID.medEnabled(kittenId, 'drontal'));
        const drontalType = document.querySelector(`input[name="${Constants.ID.drontalTypeName(kittenId)}"]:checked`)?.value
            || Constants.DRONTAL_TYPE.DRONCIT;
        const blocked = !!(drontalToggle && drontalToggle.checked) && drontalType === Constants.DRONTAL_TYPE.DRONTAL;

        if (blocked && pyrantelToggle.checked) {
            // Uncheck via a change event so existing handlers sync state,
            // status lights, results, and auto-save.
            pyrantelToggle.checked = false;
            pyrantelToggle.dispatchEvent(new Event('change'));
        }

        pyrantelToggle.disabled = blocked;
        document.querySelectorAll(`input[name="${Constants.ID.medStatusName(kittenId, 'pyrantel')}"]`)
            .forEach(input => { input.disabled = blocked; });

        const row = document.getElementById(Constants.ID.medRow(kittenId, 'pyrantel'));
        if (row) row.classList.toggle('locked', blocked);

        // Explain the lockout in place of the "Single Dose" label
        const optionLabel = document.querySelector(`#${Constants.ID.medRow(kittenId, 'pyrantel')} .option-label`);
        if (optionLabel) {
            optionLabel.textContent = blocked ? 'Included in Drontal' : 'Single Dose';
        }
    }

    /**
     * Regimen events (Panacur/Ponazuril days)
     * Data flow: Radio → State → Render
     */
    bindRegimenEvents(kittenId) {
        // Panacur regimen
        const panacurRadios = document.querySelectorAll(`input[name="${Constants.ID.panacurName(kittenId)}"]`);
        panacurRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                // Update state first
                this.updateKittenState(kittenId, { panacurDays: parseInt(radio.value) });

                // Then render
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });

        // Ponazuril regimen
        const ponazurilRadios = document.querySelectorAll(`input[name="${Constants.ID.ponazurilName(kittenId)}"]`);
        ponazurilRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                // Update state first
                this.updateKittenState(kittenId, { ponazurilDays: parseInt(radio.value) });

                // Then render
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Ringworm status events
     * Data flow: Radio → State → Render
     */
    bindRingwormEvents(kittenId) {
        const ringwormRadios = document.querySelectorAll(`input[name="${Constants.ID.ringwormName(kittenId)}"]`);
        ringwormRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                // Update state first
                this.updateKittenState(kittenId, { ringwormStatus: radio.value });

                // Then render
                this.renderer.updateRingwormStatusLight(kittenId);
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * FVRCP vaccine status events
     * Data flow: Radio → State → Render
     */
    bindFvrcpEvents(kittenId) {
        const fvrcpRadios = document.querySelectorAll(`input[name="${Constants.ID.fvrcpName(kittenId)}"]`);
        fvrcpRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.updateKittenState(kittenId, { fvrcpStatus: radio.value });

                this.renderer.updateFvrcpStatusLight(kittenId);
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Sex selector events
     * Data flow: Radio → State → Render
     */
    bindSexEvents(kittenId) {
        const sexRadios = document.querySelectorAll(`input[name="${Constants.ID.sexName(kittenId)}"]`);
        sexRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.updateKittenState(kittenId, { sex: radio.value });
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Hair length selector events
     * Data flow: Radio → State → Render
     */
    bindHairEvents(kittenId) {
        const hairRadios = document.querySelectorAll(`input[name="${Constants.ID.hairName(kittenId)}"]`);
        hairRadios.forEach(radio => {
            radio.addEventListener('change', () => {
                this.updateKittenState(kittenId, { hair: radio.value });
                this.renderer.updateResultDisplay(kittenId);
                if (window.KittenApp && window.KittenApp.resultsDisplay) {
                    window.KittenApp.resultsDisplay.updateResultsAutomatically();
                }
                this.autoSaveFormData();
            });
        });
    }

    /**
     * Name input events
     * Data flow: Input → State → Render
     */
    bindNameEvents(kittenId) {
        const nameInput = document.getElementById(Constants.ID.name(kittenId));
        if (!nameInput) return;

        nameInput.addEventListener('input', () => {
            // Update state first
            this.updateKittenState(kittenId, { name: nameInput.value.trim() });

            // Then render
            this.renderer.updateResultDisplay(kittenId);
            if (window.KittenApp && window.KittenApp.resultsDisplay) {
                window.KittenApp.resultsDisplay.updateResultsAutomatically();
            }
            this.debouncedAutoSave();
        });

        nameInput.addEventListener('blur', () => {
            this.validator.validateField(kittenId, 'name');
            if (window.KittenApp && window.KittenApp.resultsDisplay) {
                window.KittenApp.resultsDisplay.updateResultsAutomatically();
            }
            this.autoSaveFormData();
        });
    }

    /**
     * Microchip input + barcode scan events
     * Data flow: Input/Scan → State → Render → AutoSave
     */
    bindMicrochipEvents(kittenId) {
        const microchipInput = document.getElementById(Constants.ID.microchip(kittenId));
        const scanBtn = document.getElementById(Constants.ID.microchipScanBtn(kittenId));
        const fileInput = document.getElementById(Constants.ID.microchipFile(kittenId));
        const defaultPlaceholder = microchipInput ? microchipInput.placeholder : '';

        // Scan messages show inside the microchip field (as its placeholder)
        // so they never cover the Scan button.
        const showScanMessage = (text, state) => {
            if (!microchipInput) return;
            microchipInput.placeholder = text || defaultPlaceholder;
            microchipInput.classList.toggle('scan-error', state === 'error');
            microchipInput.classList.toggle('scan-pending', state === 'pending');
        };

        if (!microchipInput) return;

        // Manual text input — filter to digits only
        microchipInput.addEventListener('input', (e) => {
            showScanMessage('');
            e.target.value = e.target.value.replace(/[^0-9]/g, '');
            this.updateKittenState(kittenId, { microchip: e.target.value });
            this.renderer.updateResultDisplay(kittenId);
            if (window.KittenApp && window.KittenApp.resultsDisplay) {
                window.KittenApp.resultsDisplay.updateResultsAutomatically();
            }
            this.debouncedAutoSave();
        });

        microchipInput.addEventListener('paste', (e) => {
            e.preventDefault();
            const paste = (e.clipboardData || window.clipboardData).getData('text');
            const digits = paste.replace(/[^0-9]/g, '').slice(0, 15);
            e.target.value = digits;
            this.updateKittenState(kittenId, { microchip: digits });
            this.renderer.updateResultDisplay(kittenId);
            if (window.KittenApp && window.KittenApp.resultsDisplay) {
                window.KittenApp.resultsDisplay.updateResultsAutomatically();
            }
            this.autoSaveFormData();
        });

        microchipInput.addEventListener('blur', () => {
            this.autoSaveFormData();
        });

        // Scan button triggers hidden file input
        if (scanBtn && fileInput) {
            scanBtn.addEventListener('click', () => {
                showScanMessage('');
                fileInput.click();
            });

            // Process captured image
            fileInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;

                scanBtn.classList.add('scanning');
                const previousValue = microchipInput.value;
                microchipInput.value = '';
                showScanMessage('Reading\u2026', 'pending');

                try {
                    const result = await this._detectBarcode(file);
                    if (result) {
                        const digits = result.replace(/[^0-9]/g, '').slice(0, 15);
                        microchipInput.value = digits;
                        this.updateKittenState(kittenId, { microchip: digits });
                        this.renderer.updateResultDisplay(kittenId);
                        if (window.KittenApp && window.KittenApp.resultsDisplay) {
                            window.KittenApp.resultsDisplay.updateResultsAutomatically();
                        }
                        this.autoSaveFormData();
                        showScanMessage('');
                    } else {
                        microchipInput.value = previousValue;
                        showScanMessage(previousValue ? '' : 'No barcode found \u2014 try again', 'error');
                    }
                } catch (err) {
                    console.warn('Barcode detection failed:', err);
                    microchipInput.value = previousValue;
                    showScanMessage(previousValue ? '' : 'Scan failed \u2014 try again', 'error');
                } finally {
                    scanBtn.classList.remove('scanning');
                    fileInput.value = '';
                }
            });
        }
    }

    /**
     * Detect barcode from an image file using BarcodeDetector API
     * @param {File} imageFile - The captured image
     * @returns {Promise<string|null>} The raw barcode value, or null
     */
    async _detectBarcode(imageFile) {
        const bitmap = await createImageBitmap(imageFile);
        const detector = new BarcodeDetector({
            formats: ['code_128', 'code_39', 'itf', 'ean_13', 'ean_8', 'codabar']
        });

        const barcodes = await detector.detect(bitmap);
        bitmap.close();

        if (barcodes.length === 0) return null;

        // Prefer a 15-digit numeric result if multiple barcodes found
        const numeric15 = barcodes.find(b => /^\d{15}$/.test(b.rawValue));
        return numeric15 ? numeric15.rawValue : barcodes[0].rawValue;
    }

    // ==========================================
    // Kitten Management
    // ==========================================

    /**
     * Add a new kitten form
     */
    addKitten() {
        const container = document.getElementById(Constants.ELEMENTS.KITTENS_CONTAINER);
        const kittenId = `kitten-${this.appState.incrementKittenCounter()}`;
        const kittenCounter = this.appState.getKittenCounter();

        const kittenForm = document.createElement('div');
        kittenForm.className = Constants.CSS.KITTEN_FORM;
        kittenForm.id = kittenId;

        kittenForm.innerHTML = FormTemplate.generate(kittenId, kittenCounter);

        container.appendChild(kittenForm);

        // Update pagination dots
        this.pagination.updatePaginationDots();

        // Scroll to new kitten on mobile, or vertically on desktop
        const formCount = container.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`).length;
        if (formCount > 1) {
            const isMobile = window.matchMedia('(max-width: 768px)').matches;

            if (isMobile) {
                this.pagination.scrollToNewKitten(formCount);
            } else {
                // On desktop, scroll vertically to the new form
                const nav = document.querySelector('nav');
                const navHeight = nav ? nav.offsetHeight : 0;

                const formRect = kittenForm.getBoundingClientRect();
                const scrollTop = window.pageYOffset || document.documentElement.scrollTop;

                const targetScrollPosition = formRect.top + scrollTop - navHeight;

                window.scrollTo({
                    top: targetScrollPosition,
                    behavior: 'smooth'
                });
            }
        }

        // Bind all event listeners using unified method
        this.bindKittenFormEvents(kittenId);

        // Initialize medication row states and status lights
        Constants.MEDICATIONS.forEach(med => {
            this.renderer.updateMedicationRowState(kittenId, med);
            this.renderer.updateStatusLight(kittenId, med);
        });
        this.renderer.updateRingwormStatusLight(kittenId);
        this.renderer.updateFvrcpStatusLight(kittenId);

        // Copy settings from the first kitten if available
        const allKittens = document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`);
        if (allKittens.length > 1) {
            const firstKittenId = allKittens[0].id;
            if (firstKittenId !== kittenId) {
                this.copySettingsFromKitten(firstKittenId, kittenId);
            }
        }
    }

    /**
     * Copy medication settings from one kitten to another
     * @param {string} sourceId - Source kitten ID
     * @param {string} targetId - Target kitten ID
     */
    copySettingsFromKitten(sourceId, targetId) {
        // Copy medication toggle states (enabled/disabled)
        Constants.MEDICATIONS.forEach(med => {
            const sourceToggle = document.getElementById(`${sourceId}-${med}-enabled`);
            const targetToggle = document.getElementById(`${targetId}-${med}-enabled`);
            if (sourceToggle && targetToggle) {
                targetToggle.checked = sourceToggle.checked;
                this.renderer.updateMedicationRowState(targetId, med);
            }
        });

        // Copy medication status (To Do / Delay / Done)
        Constants.MEDICATIONS.forEach(med => {
            const sourceStatus = document.querySelector(`input[name="${sourceId}-${med}-status"]:checked`);
            if (sourceStatus) {
                const targetStatus = document.getElementById(`${targetId}-${med}-status-${sourceStatus.value}`);
                if (targetStatus) {
                    targetStatus.checked = true;
                    this.renderer.updateStatusLight(targetId, med);
                }
            }
        });

        // Copy Topical type (Revolution / Advantage)
        const sourceTopical = document.querySelector(`input[name="${sourceId}-topical"]:checked`);
        if (sourceTopical) {
            const targetTopical = document.getElementById(`${targetId}-topical-${sourceTopical.value}`);
            if (targetTopical) targetTopical.checked = true;
        }

        // Copy Dewormer type (Droncit / Drontal)
        const sourceDrontalType = document.querySelector(`input[name="${sourceId}-drontal-type"]:checked`);
        if (sourceDrontalType) {
            const targetDrontalType = document.getElementById(`${targetId}-drontal-type-${sourceDrontalType.value}`);
            if (targetDrontalType) targetDrontalType.checked = true;
        }
        this.updateDrontalLabel(targetId);
        this.updatePyrantelAvailability(targetId);

        // Copy Panacur Duration
        const sourcePanacur = document.querySelector(`input[name="${sourceId}-panacur"]:checked`);
        if (sourcePanacur) {
            const targetPanacur = document.getElementById(`${targetId}-panacur-${sourcePanacur.value}`);
            if (targetPanacur) targetPanacur.checked = true;
        }

        // Copy Ponazuril Duration
        const sourcePonazuril = document.querySelector(`input[name="${sourceId}-ponazuril"]:checked`);
        if (sourcePonazuril) {
            const targetPonazuril = document.getElementById(`${targetId}-ponazuril-${sourcePonazuril.value}`);
            if (targetPonazuril) targetPonazuril.checked = true;
        }

        // Copy Ringworm Settings
        const sourceRingworm = document.querySelector(`input[name="${sourceId}-ringworm-status"]:checked`);
        if (sourceRingworm) {
            const targetRingworm = document.getElementById(`${targetId}-ringworm-${sourceRingworm.value}`);
            if (targetRingworm) {
                targetRingworm.checked = true;
                this.renderer.updateRingwormStatusLight(targetId);
            }
        }

        // Copy FVRCP Settings
        const sourceFvrcp = document.querySelector(`input[name="${sourceId}-fvrcp-status"]:checked`);
        if (sourceFvrcp) {
            const targetFvrcp = document.getElementById(`${targetId}-fvrcp-${sourceFvrcp.value}`);
            if (targetFvrcp) {
                targetFvrcp.checked = true;
                this.renderer.updateFvrcpStatusLight(targetId);
            }
        }

        // Copy added medications
        if (window.CustomMeds) CustomMeds.copy(sourceId, targetId);

        // Sync state from copied DOM values (State as source of truth)
        this.syncFormToState(targetId);

        // Update UI
        this.renderer.updateResultDisplay(targetId);
    }

    /**
     * Remove a kitten form
     * @param {string} kittenId - The kitten ID to remove
     */
    removeKitten(kittenId) {
        const element = document.getElementById(kittenId);
        if (!element) return;

        // Last remaining cat: clear its data instead of leaving an empty page
        if (document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`).length <= 1) {
            window.KittenApp.mainApp.clearAllData(
                'Are you sure you want to clear this cat\'s data?\n\nThis cannot be undone.'
            );
            return;
        }

        // Simple confirmation for removing a kitten form
        const confirmed = confirm('Are you sure you want to remove this cat form?');
        if (!confirmed) {
            return;
        }

        // Remove from DOM
        element.remove();

        // Remove from state (State as source of truth)
        this.appState.removeKitten(kittenId);

        // Update pagination
        const kittenForms = document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`);
        this.pagination.adjustForRemovedKitten(kittenForms.length);

        if (window.KittenApp && window.KittenApp.resultsDisplay) {
            window.KittenApp.resultsDisplay.updateResultsAutomatically();
        }
        this.autoSaveFormData();
    }

    // ==========================================
    // Legacy Methods (for backward compatibility)
    // ==========================================

    /**
     * @deprecated Use bindKittenFormEvents instead
     */
    addMedicationListeners(kittenId) {
        // Delegates to the new unified event binding
        this.bindMedicationToggleEvents(kittenId);
        this.bindMedicationStatusEvents(kittenId);
        this.bindTopicalEvents(kittenId);
        this.bindRegimenEvents(kittenId);
        this.bindRingwormEvents(kittenId);
        this.bindFvrcpEvents(kittenId);
    }

    /**
     * @deprecated Now handled by updateMedicationRowState
     */
    updateFleaCheckboxStates(kittenId) {
        // Legacy method - now handled by updateMedicationRowState and toggle switches
    }

    /**
     * @deprecated Use bindKittenFormEvents instead
     */
    addValidationListeners(kittenId) {
        // Now handled by bindNameEvents and bindWeightEvents
    }
}

// Export to global namespace
window.FormManager = FormManager;
