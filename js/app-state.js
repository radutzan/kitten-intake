/**
 * App State Module - State management, utilities, and constants
 * Handles centralized application state and utility functions
 */

class AppState {
    constructor() {
        this.state = {
            kittens: [],
            kittenCounter: 0
        };

        // Track previous state values for change detection
        this._previousState = new Map();

        // Change listeners for pub/sub notifications
        this._changeListeners = [];

        // Legacy support - use Constants.MESSAGES.OUT_OF_RANGE instead
        this.constants = {
            outOfRangeString: Constants.MESSAGES.OUT_OF_RANGE
        };
    }

    // ==========================================
    // Change Detection & Notification System
    // ==========================================

    /**
     * Subscribe to state changes
     * @param {Function} listener - Callback function(changedFields, kittenId)
     * @returns {Function} Unsubscribe function
     */
    subscribe(listener) {
        this._changeListeners.push(listener);
        return () => {
            const index = this._changeListeners.indexOf(listener);
            if (index > -1) {
                this._changeListeners.splice(index, 1);
            }
        };
    }

    /**
     * Notify all listeners of state changes
     * @param {string[]} changedFields - Array of field names that changed
     * @param {string} kittenId - Optional kitten ID for kitten-specific changes
     */
    _notifyListeners(changedFields, kittenId = null) {
        this._changeListeners.forEach(listener => {
            try {
                listener(changedFields, kittenId);
            } catch (e) {
                console.error('State change listener error:', e);
            }
        });
    }

    /**
     * Check if a value has changed and update tracking
     * @param {string} key - Unique key for the value (e.g., "kitten-1-weightGrams")
     * @param {*} newValue - The new value to compare
     * @returns {boolean} True if value changed, false otherwise
     */
    hasChanged(key, newValue) {
        const previousValue = this._previousState.get(key);

        // Handle special cases for comparison
        if (previousValue === newValue) return false;
        if (typeof previousValue === 'number' && typeof newValue === 'number') {
            // Use epsilon comparison for floats
            if (Math.abs(previousValue - newValue) < 0.0001) return false;
        }

        // Value has changed - update tracking
        this._previousState.set(key, newValue);
        return true;
    }

    /**
     * Get the previous value for a key
     * @param {string} key - Unique key
     * @returns {*} Previous value or undefined
     */
    getPreviousValue(key) {
        return this._previousState.get(key);
    }

    /**
     * Clear change tracking for a specific kitten (useful when kitten is removed)
     * @param {string} kittenId - The kitten ID to clear
     */
    clearKittenTracking(kittenId) {
        const keysToDelete = [];
        for (const key of this._previousState.keys()) {
            if (key.startsWith(kittenId + '-')) {
                keysToDelete.push(key);
            }
        }
        keysToDelete.forEach(key => this._previousState.delete(key));
    }

    // ==========================================
    // Kitten CRUD Methods (State as Source of Truth)
    // ==========================================

    /**
     * Add a new kitten to state
     * @param {Object} kittenData - Initial kitten data
     * @returns {Object} The added kitten with ID
     */
    addKitten(kittenData) {
        const kitten = {
            id: kittenData.id || `kitten-${this.incrementKittenCounter()}`,
            name: kittenData.name || '',
            microchip: kittenData.microchip || '',
            weightGrams: kittenData.weightGrams || 0,
            weightLb: kittenData.weightLb || 0,
            topical: kittenData.topical || Constants.DEFAULTS.TOPICAL,
            drontalType: kittenData.drontalType || Constants.DRONTAL_TYPE.DRONCIT,
            panacurDays: kittenData.panacurDays ?? Constants.DEFAULTS.PANACUR_DAYS,
            ponazurilDays: kittenData.ponazurilDays ?? Constants.DEFAULTS.PONAZURIL_DAYS,
            ringwormStatus: kittenData.ringwormStatus || Constants.RINGWORM_STATUS.NOT_SCANNED,
            fvrcpStatus: kittenData.fvrcpStatus || Constants.FVRCP_STATUS.UNKNOWN,
            medicationStatus: kittenData.medicationStatus || {
                flea: Constants.STATUS.TODO,
                capstar: Constants.STATUS.TODO,
                panacur: Constants.STATUS.TODO,
                ponazuril: Constants.STATUS.TODO,
                drontal: Constants.STATUS.TODO,
                nexgard: Constants.STATUS.TODO,
                pyrantel: Constants.STATUS.TODO
            },
            medicationEnabled: kittenData.medicationEnabled || {
                flea: true,
                capstar: true,
                panacur: true,
                ponazuril: true,
                drontal: true,
                nexgard: false,
                pyrantel: false
            },
            ...kittenData
        };

        this.state.kittens.push(kitten);
        this._notifyListeners(['kittens', 'kittenAdded'], kitten.id);
        return kitten;
    }

    /**
     * Update a kitten's data with change detection
     * @param {string} kittenId - The kitten ID to update
     * @param {Object} updates - Object with fields to update
     * @returns {string[]} Array of field names that actually changed
     */
    updateKitten(kittenId, updates) {
        const kitten = this.getKitten(kittenId);
        if (!kitten) return [];

        const changedFields = [];

        for (const [field, value] of Object.entries(updates)) {
            const trackingKey = `${kittenId}-${field}`;

            if (this.hasChanged(trackingKey, value)) {
                kitten[field] = value;
                changedFields.push(field);
            }
        }

        if (changedFields.length > 0) {
            this._notifyListeners(changedFields, kittenId);
        }

        return changedFields;
    }

    /**
     * Remove a kitten from state
     * @param {string} kittenId - The kitten ID to remove
     * @returns {boolean} True if removed, false if not found
     */
    removeKitten(kittenId) {
        const index = this.state.kittens.findIndex(k => k.id === kittenId);
        if (index === -1) return false;

        this.state.kittens.splice(index, 1);
        this.clearKittenTracking(kittenId);
        this._notifyListeners(['kittens', 'kittenRemoved'], kittenId);
        return true;
    }

    /**
     * Get a kitten by ID
     * @param {string} kittenId - The kitten ID
     * @returns {Object|undefined} The kitten object or undefined
     */
    getKitten(kittenId) {
        return this.state.kittens.find(k => k.id === kittenId);
    }

    /**
     * Check if a kitten exists
     * @param {string} kittenId - The kitten ID
     * @returns {boolean} True if exists
     */
    hasKitten(kittenId) {
        return this.state.kittens.some(k => k.id === kittenId);
    }

    /**
     * Debounce utility - delays function execution until after wait ms have elapsed
     * since the last time the debounced function was invoked
     * @param {Function} fn - Function to debounce
     * @param {number} delay - Delay in milliseconds
     * @returns {Function} Debounced function
     */
    static debounce(fn, delay) {
        let timeoutId;
        return function(...args) {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(() => fn.apply(this, args), delay);
        };
    }

    // State management
    getState() {
        return this.state;
    }

    updateState(newState) {
        this.state = { ...this.state, ...newState };
    }

    getKittens() {
        return this.state.kittens;
    }

    setKittens(kittens) {
        this.state.kittens = kittens;
    }

    getKittenCounter() {
        return this.state.kittenCounter;
    }

    setKittenCounter(counter) {
        this.state.kittenCounter = counter;
    }

    incrementKittenCounter() {
        this.state.kittenCounter++;
        return this.state.kittenCounter;
    }

    // Constants
    getOutOfRangeString() {
        return this.constants.outOfRangeString;
    }

    // Utility Functions
    static convertToPounds(grams) {
        return grams / 453.59237;
    }

    static convertToGrams(pounds) {
        return pounds * 453.59237;
    }

    /**
     * Format a number with thousands separators and optional decimal places
     * @param {number} num - The number to format
     * @param {number} decimals - Number of decimal places (default: 0 for integers)
     * @returns {string} Formatted number string
     */
    /**
     * Name with sex and hair length for headers, e.g. "Mittens (F, DSH)"
     */
    static formatKittenLabel(name, sex, hair) {
        const sexDisplay = sex === 'female' ? 'F' : sex === 'male' ? 'M' : '';
        const hairDisplay = (hair || Constants.DEFAULTS.HAIR).toUpperCase();
        const details = [sexDisplay, hairDisplay].filter(Boolean).join(', ');
        return `${name} (${details})`;
    }

    static formatNumber(num, decimals = 0) {
        if (typeof num !== 'number' || isNaN(num)) {
            return String(num);
        }
        return num.toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });
    }

    /**
     * Format a dose amount, trimming trailing zeros (0.20 → 0.2, 1.00 → 1).
     * @param {number} num - The dose amount
     * @param {number} decimals - Maximum decimal places (default 2)
     * @returns {string} Formatted dose
     */
    static formatDose(num, decimals = 2) {
        if (typeof num !== 'number' || isNaN(num)) {
            return String(num);
        }
        return num.toLocaleString('en-US', {
            maximumFractionDigits: decimals
        });
    }

    /**
     * Markup for a route-of-administration tag (e.g. the yellow "Topical" pill
     * shown beside flea med and NexGard doses).
     * @param {string} label - Tag text
     * @returns {string} HTML string
     */
    static routeTag(label = 'Topical') {
        return `<span class="route-tag">${label}</span>`;
    }

    /** Today's local date as YYYY-MM-DD (the <input type="date"> value format). */
    static todayISO() {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }

    /** Session-wide intake date as YYYY-MM-DD; falls back to today when unset/invalid. */
    static getIntakeDateISO() {
        const input = document.getElementById('intake-date');
        const value = input ? input.value : '';
        return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : AppState.todayISO();
    }

    /** Session-wide intake date as a local Date (midnight). */
    static getIntakeDate() {
        const [year, month, day] = AppState.getIntakeDateISO().split('-').map(Number);
        return new Date(year, month - 1, day);
    }

    /** Set the intake date input (YYYY-MM-DD); invalid/empty values reset to today. */
    static setIntakeDate(value) {
        const input = document.getElementById('intake-date');
        if (!input) return;
        input.value = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : AppState.todayISO();
        AppState.updateDateTime();
    }

    /** Checklist "Start on" date (YYYY-MM-DD), or null to start on the scheduled first day. */
    static getChecklistStart() {
        return AppState._checklistStart || null;
    }

    static setChecklistStart(value) {
        AppState._checklistStart = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : null;
    }

    /** Convert a schedule day ("M/D/YYYY" from formatDate) to YYYY-MM-DD. */
    static dayToISO(day) {
        const [month, date, year] = day.split('/');
        return `${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
    }

    static updateDateTime() {
        const date = AppState.getIntakeDate();

        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                           'July', 'August', 'September', 'October', 'November', 'December'];

        // "Wednesday, August 27 2025" — the intake date, shared by all cats in the session
        const dateString = `${dayNames[date.getDay()]}, ${monthNames[date.getMonth()]} ${date.getDate()} ${date.getFullYear()}`;

        // Nav pill shows the short MM/DD/YY form
        const pillText = document.getElementById('intake-date-text');
        if (pillText) {
            const pad = (n) => String(n).padStart(2, '0');
            pillText.textContent = `${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${String(date.getFullYear()).slice(-2)}`;
        }

        // Update the print heading (also mirrored into the PDF title/filename)
        const headerElement = document.querySelector('h2.print-only');
        if (headerElement) {
            headerElement.textContent = 'Cat Intake • ' + dateString;
        }
    }

    static formatDate(date) {
        return date.toLocaleDateString('en-US', {
            month: 'numeric',
            day: 'numeric',
            year: 'numeric'
        });
    }

    // Format date for display (without year)
    static formatDateForDisplay(dateString) {
        const parts = dateString.split('/');
        return `${parts[0]}/${parts[1]}`;
    }

    // Helper to get medication status
    getMedicationStatus(kittenId, medType) {
        const toggleCheckbox = document.getElementById(Constants.ID.medEnabled(kittenId, medType));
        if (toggleCheckbox && !toggleCheckbox.checked) {
            return Constants.STATUS.SKIP;
        }

        const statusRadios = document.querySelectorAll(`input[name="${Constants.ID.medStatusName(kittenId, medType)}"]`);
        let status = Constants.STATUS.TODO;
        statusRadios.forEach(radio => {
            if (radio.checked) status = radio.value;
        });
        return status;
    }

    // Data Collection
    collectKittenData() {
        const kittenForms = document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`);
        const collectedKittens = [];

        kittenForms.forEach(form => {
            const kittenId = form.id;
            const name = document.getElementById(Constants.ID.name(kittenId)).value.trim();
            const microchipInput = document.getElementById(Constants.ID.microchip(kittenId));
            const microchip = microchipInput ? microchipInput.value.trim() : '';
            const weightGrams = parseFloat(document.getElementById(Constants.ID.weight(kittenId)).value);
            const weightLb = AppState.convertToPounds(weightGrams);

            const topicalRadios = document.querySelectorAll(`input[name="${Constants.ID.topicalName(kittenId)}"]`);
            let topical = Constants.DEFAULTS.TOPICAL;
            topicalRadios.forEach(radio => {
                if (radio.checked) topical = radio.value;
            });

            // Get dewormer type (Droncit injectable / Drontal tablet)
            const drontalTypeRadios = document.querySelectorAll(`input[name="${Constants.ID.drontalTypeName(kittenId)}"]`);
            let drontalType = Constants.DRONTAL_TYPE.DRONCIT;
            drontalTypeRadios.forEach(radio => {
                if (radio.checked) drontalType = radio.value;
            });

            // Get medication statuses using new system
            const fleaStatus = this.getMedicationStatus(kittenId, 'flea');
            const capstarStatus = this.getMedicationStatus(kittenId, 'capstar');
            const panacurStatus = this.getMedicationStatus(kittenId, 'panacur');
            const ponazurilStatus = this.getMedicationStatus(kittenId, 'ponazuril');
            const drontalStatus = this.getMedicationStatus(kittenId, 'drontal');
            const nexgardStatus = this.getMedicationStatus(kittenId, 'nexgard');
            const pyrantelStatus = this.getMedicationStatus(kittenId, 'pyrantel');

            // Convert status to boolean for backward compatibility
            const fleaGiven = fleaStatus === Constants.STATUS.DONE;

            const panacurRadios = document.querySelectorAll(`input[name="${Constants.ID.panacurName(kittenId)}"]`);
            let panacurDays = Constants.DEFAULTS.PANACUR_DAYS;
            panacurRadios.forEach(radio => {
                if (radio.checked) panacurDays = parseInt(radio.value);
            });

            const ponazurilRadios = document.querySelectorAll(`input[name="${Constants.ID.ponazurilName(kittenId)}"]`);
            let ponazurilDays = Constants.DEFAULTS.PONAZURIL_DAYS;
            ponazurilRadios.forEach(radio => {
                if (radio.checked) ponazurilDays = parseInt(radio.value);
            });

            // Convert status to boolean for backward compatibility with schedule system
            const panacurDay1Given = panacurStatus === Constants.STATUS.DONE;
            const ponazurilDay1Given = ponazurilStatus === Constants.STATUS.DONE;
            const drontalDay1Given = drontalStatus === Constants.STATUS.DONE;
            const nexgardDay1Given = nexgardStatus === Constants.STATUS.DONE;
            const capstarDay1Given = capstarStatus === Constants.STATUS.DONE;
            const pyrantelDay1Given = pyrantelStatus === Constants.STATUS.DONE;

            // Get sex
            const sexRadios = document.querySelectorAll(`input[name="${Constants.ID.sexName(kittenId)}"]`);
            let sex = Constants.DEFAULTS.SEX;
            sexRadios.forEach(radio => {
                if (radio.checked) sex = radio.value;
            });

            // Get hair length
            const hairRadio = document.querySelector(`input[name="${Constants.ID.hairName(kittenId)}"]:checked`);
            const hair = hairRadio ? hairRadio.value : Constants.DEFAULTS.HAIR;

            // Get ringworm data
            const ringwormRadios = document.querySelectorAll(`input[name="${Constants.ID.ringwormName(kittenId)}"]`);
            let ringwormStatus = Constants.RINGWORM_STATUS.NOT_SCANNED;
            ringwormRadios.forEach(radio => {
                if (radio.checked) ringwormStatus = radio.value;
            });

            // Get FVRCP data
            const fvrcpRadios = document.querySelectorAll(`input[name="${Constants.ID.fvrcpName(kittenId)}"]`);
            let fvrcpStatus = Constants.FVRCP_STATUS.UNKNOWN;
            fvrcpRadios.forEach(radio => {
                if (radio.checked) fvrcpStatus = radio.value;
            });

            const kitten = {
                id: kittenId,
                name,
                microchip,
                sex,
                hair,
                weightGrams,
                weightLb,
                topical: fleaStatus === Constants.STATUS.SKIP ? Constants.TOPICAL.NONE : topical,
                drontalType,
                fleaGiven,
                panacurDays: panacurStatus === Constants.STATUS.SKIP ? 0 : panacurDays,
                ponazurilDays: ponazurilStatus === Constants.STATUS.SKIP ? 0 : ponazurilDays,
                ringwormStatus,
                fvrcpStatus,
                day1Given: {
                    panacur: panacurDay1Given,
                    ponazuril: ponazurilDay1Given,
                    drontal: drontalDay1Given,
                    nexgard: nexgardDay1Given,
                    capstar: capstarDay1Given,
                    pyrantel: pyrantelDay1Given
                },
                // New medication status fields
                medicationStatus: {
                    flea: fleaStatus,
                    capstar: capstarStatus,
                    panacur: panacurStatus,
                    ponazuril: ponazurilStatus,
                    drontal: drontalStatus,
                    nexgard: nexgardStatus,
                    pyrantel: pyrantelStatus
                },
                // Medications added with "+ Add Medication"
                customMeds: window.CustomMeds ? CustomMeds.read(kittenId) : []
            };

            collectedKittens.push(kitten);
        });

        this.setKittens(collectedKittens);
        return collectedKittens;
    }
}

// Export to global namespace
window.AppState = AppState;