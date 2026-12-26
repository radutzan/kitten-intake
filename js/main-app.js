/**
 * Main App Module - Application initialization and coordination
 * Coordinates all modules and provides legacy function wrappers
 */

class MainApp {
    constructor() {
        this.initializeModules();
        this.setupGlobalFunctions();
        this.setupGlobalVariables();
        this.init();
    }

    initializeModules() {
        // Initialize core modules
        this.appState = new AppState();
        this.doseCalculator = DoseCalculator;

        // Initialize feature modules with dependencies
        this.formManager = new FormManager(this.appState, this.doseCalculator);
        this.scheduleManager = new ScheduleManager(this.appState);
        this.resultsDisplay = new ResultsDisplay(this.appState, this.scheduleManager, this.doseCalculator);
        this.printManager = new PrintManager(this.appState, this.resultsDisplay);
        this.printManager.onPrint = (kittenIds, positions) => this.handlePrint(kittenIds, positions);
        this.pdfShareManager = new PdfShareManager(this.appState, this.printManager);
        this.printManager.onShare = (kittenIds) => this.pdfShareManager.share(kittenIds);
        this.pdfShareManager.onPrintFallback = (kittenIds) => this.handlePrint(kittenIds, kittenIds ? this.positionsOf(kittenIds) : null);
        this.urlStateManager = new UrlStateManager();
        this.pageZoomManager = new PageZoomManager();

        // Store references in global namespace for easy access
        window.KittenApp = {
            appState: this.appState,
            doseCalculator: this.doseCalculator,
            formManager: this.formManager,
            scheduleManager: this.scheduleManager,
            resultsDisplay: this.resultsDisplay,
            printManager: this.printManager,
            urlStateManager: this.urlStateManager,
            pageZoomManager: this.pageZoomManager,
            mainApp: this
        };
    }

    setupGlobalVariables() {
        // Legacy global variables for localStorage compatibility
        window.kittens = [];
        window.kittenCounter = 0;
        
        // Sync global variables with app state
        Object.defineProperty(window, 'kittens', {
            get: () => this.appState.getKittens(),
            set: (value) => this.appState.setKittens(value)
        });
        
        Object.defineProperty(window, 'kittenCounter', {
            get: () => this.appState.getKittenCounter(),
            set: (value) => this.appState.setKittenCounter(value)
        });
    }

    setupGlobalFunctions() {
        // Legacy function wrappers for HTML event handlers
        window.addKitten = () => {
            this.formManager.addKitten();
            this.resultsDisplay.updateResultsAutomatically();
            this.resultsDisplay.updateHeaderButtons();
            this.urlStateManager.updateUrlNow();
        };
        
        window.removeKitten = (kittenId) => {
            this.formManager.removeKitten(kittenId);
            this.urlStateManager.updateUrlNow();
        };
        
        window.printSection = (section) => {
            this.printManager.printSection(section);
        };
        
        window.clearAllData = () => {
            this.clearAllData();
        };
        
        window.calculateAndDisplay = () => {
            this.resultsDisplay.updateResultsAutomatically();
        };
        
        window.updateResultsAutomatically = () => {
            this.resultsDisplay.updateResultsAutomatically();
        };
        
        window.updateWeightDisplay = (kittenId) => {
            this.formManager.updateWeightDisplay(kittenId);
        };
        
        window.updateResultDisplay = (kittenId) => {
            this.formManager.updateResultDisplay(kittenId);
        };
        
        window.updateFleaCheckboxStates = (kittenId) => {
            this.formManager.updateFleaCheckboxStates(kittenId);
        };
        
        window.validateField = (kittenId, fieldName) => {
            return this.formManager.validateField(kittenId, fieldName);
        };
        
        window.validateAllKittens = () => {
            return this.formManager.validateAllKittens();
        };
        
        // Utility functions
        window.convertToPounds = (grams) => {
            return AppState.convertToPounds(grams);
        };
        
        window.updateDateTime = () => {
            AppState.updateDateTime();
        };
    }

    init() {
        this.setupPrintOrientation();
        this.setupEventListeners();
        AppState.setIntakeDate(AppState.todayISO()); // Default; restored sessions override it
        const printSelection = this.urlStateManager.takePrintSelection();

        // Check for URL state first (shared link)
        if (this.urlStateManager.isSharedLink()) {
            // This is a genuinely shared link - load it temporarily
            const urlData = this.urlStateManager.loadTemporarily();
            if (urlData) {
                // Load URL state instead of localStorage
                localStorageManager.restoreFormData(urlData);
                this.showSharedUrlBanner();
                setTimeout(() => {
                    this.resultsDisplay.updateResultsAutomatically();
                    this.resultsDisplay.updateHeaderButtons();
                    // Update pagination dots for mobile
                    this.formManager.updatePaginationDots();
                }, 100);
            } else {
                // URL state was invalid, fall back to normal flow
                this.loadNormalState();
            }
        } else if (this.urlStateManager.isTemporaryStateLoaded()) {
            // We were viewing a shared form but URL was cleared - show banner
            this.showSharedUrlBanner();
            this.loadNormalState();
        } else {
            // Normal load from localStorage (includes reload with matching URL)
            this.loadNormalState();
        }

        // Handed off from the iOS Home Screen app to print: reopen the picker with
        // the same cats. Same delay as the restore timers above, so it runs after them.
        if (printSelection) {
            setTimeout(() => this.printManager.openPicker(printSelection), 100);
        }

        // Hide results section initially
        document.getElementById('results-section').style.display = 'none';

        // Touch event for mobile devices
        document.addEventListener("touchstart", function(){}, true);
    }

    loadNormalState() {
        // Try to restore saved data from localStorage
        const savedData = localStorageManager.loadFormData();
        if (savedData) {
            // Restore saved forms
            localStorageManager.restoreFormData(savedData);
            // Update all calculations and displays
            setTimeout(() => {
                this.resultsDisplay.updateResultsAutomatically();
                this.resultsDisplay.updateHeaderButtons();
                // Update pagination dots for mobile
                this.formManager.updatePaginationDots();
                // Update URL to reflect restored state
                this.urlStateManager.updateUrlNow();
            }, 100);
        } else {
            // No saved data, create default first kitten form
            this.formManager.addKitten();
            this.resultsDisplay.updateHeaderButtons();
            // Update URL for empty form
            this.urlStateManager.updateUrlNow();
        }
    }

    showSharedUrlBanner() {
        const banner = document.getElementById('shared-url-banner');
        if (banner) {
            banner.style.display = 'block';

            // Update message with backup info if available
            const backupInfo = this.urlStateManager.getBackupInfo();
            const messageSpan = banner.querySelector('.shared-url-message');
            if (messageSpan && backupInfo && backupInfo.kittenCount > 0) {
                messageSpan.textContent = `Viewing shared form (your ${backupInfo.kittenCount} cat${backupInfo.kittenCount > 1 ? 's' : ''} backed up)`;
            }
        }
    }

    hideSharedUrlBanner() {
        const banner = document.getElementById('shared-url-banner');
        if (banner) {
            banner.style.display = 'none';
        }
    }

    setupEventListeners() {
        // Global event listeners
        document.getElementById('add-kitten-btn').addEventListener('click', () => {
            window.addKitten();
        });

        // Intake date applies to every cat in the session
        const intakeDateInput = document.getElementById('intake-date');

        // The input is invisible over the pill; open the picker on any click
        // (desktop browsers otherwise only open it from the calendar icon)
        intakeDateInput.addEventListener('click', () => {
            try { intakeDateInput.showPicker(); } catch (e) { /* native tap handling */ }
        });

        intakeDateInput.addEventListener('change', (e) => {
            if (!e.target.value) e.target.value = AppState.todayISO();
            AppState.updateDateTime();
            // A new intake date restarts the checklist on its normal schedule
            AppState.setChecklistStart(null);
            this.resultsDisplay.updateResultsAutomatically();
            this.autoSaveFormData();
        });

        // Foster checklist "Start on" date: moves the first row (and every row after it)
        const checklistStartInput = document.getElementById('checklist-start-date');
        checklistStartInput.addEventListener('change', (e) => {
            AppState.setChecklistStart(e.target.value);
            this.resultsDisplay.updateResultsAutomatically();
            this.autoSaveFormData();
        });

        document.getElementById('nav-update-btn').hidden = !this.isHomeScreenApp();

        // Tell the All Meds Calculator which cat was open, for its "Use Cat #N Weight"
        // button. The link click covers opening it in a new tab.
        const kittensContainer = document.getElementById(Constants.ELEMENTS.KITTENS_CONTAINER);
        ['focusin', 'click'].forEach(type => kittensContainer.addEventListener(type, (e) => {
            const form = e.target.closest(`.${Constants.CSS.KITTEN_FORM}`);
            if (form) this.lastTouchedCatId = form.id;
        }));
        document.querySelector('#nav-menu-dropdown a[href="calc/"]').addEventListener('click', () => this.saveOpenCat());
        window.addEventListener('pagehide', () => this.saveOpenCat());

        // Nav menu dropdown
        const menuBtn = document.getElementById('nav-menu-btn');
        const menuDropdown = document.getElementById('nav-menu-dropdown');

        menuBtn.addEventListener('click', () => {
            menuDropdown.classList.toggle('open');
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.nav-menu-container')) {
                menuDropdown.classList.remove('open');
            }
        });

        // Handle menu actions
        menuDropdown.addEventListener('click', (e) => {
            const action = e.target.dataset.action;
            if (!action) return;

            menuDropdown.classList.remove('open');

            switch (action) {
                case 'clear':
                    window.clearAllData();
                    break;
                case 'share':
                    this.handleShare();
                    break;
                case 'print':
                    this.openPrint();
                    break;
                case 'share-pdf-all':
                    this.pdfShareManager.share();
                    break;
                case 'share-pdf-select':
                    // With one cat there's nothing to pick
                    if (document.querySelectorAll('.kitten-form').length > 1) {
                        this.printManager.openPicker(null, 'share');
                    } else {
                        this.pdfShareManager.share();
                    }
                    break;
                case 'zoom':
                    this.pageZoomManager.open();
                    break;
                case 'update':
                    this.getLatestVersion();
                    break;
            }
        });

        // Share PDF (All) shortcut beside the menu
        document.getElementById('nav-pdf-btn').addEventListener('click', () => {
            this.pdfShareManager.share();
        });

        // Eject button (restore backed up data)
        document.getElementById('eject-btn').addEventListener('click', () => {
            this.urlStateManager.ejectAndRestore();
        });

        // Keep button (accept shared data as own)
        document.getElementById('keep-btn').addEventListener('click', () => {
            this.urlStateManager.keepUrlState();
            this.hideSharedUrlBanner();
        });

        // Header print buttons
        // document.getElementById('print-checklist-btn').addEventListener('click', () => {
        //     window.printSection('checklist');
        // });

        // document.getElementById('print-dosages-btn').addEventListener('click', () => {
        //     window.printSection('dispense');
        // });
    }

    /**
     * The card of the cat being worked on. Phones show one card at a time, so it's
     * the one on screen. Wider screens stack them all: the last one touched, or
     * else the one nearest the middle of the window.
     * @returns {HTMLElement|null}
     */
    getOpenCatForm() {
        const forms = Array.from(document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`));
        if (forms.length === 0) return null;

        if (window.matchMedia('(max-width: 768px)').matches) {
            return forms[this.formManager.pagination.getCurrentPageIndex()] || forms[0];
        }

        const touched = forms.find(form => form.id === this.lastTouchedCatId);
        if (touched) return touched;

        const middle = window.innerHeight / 2;
        const distance = (form) => {
            const { top, bottom } = form.getBoundingClientRect();
            return Math.max(top - middle, middle - bottom, 0);
        };
        return forms.reduce((best, form) => distance(form) < distance(best) ? form : best);
    }

    /**
     * Save the open cat's number and weight (as typed, with its unit) for /calc/
     */
    saveOpenCat() {
        try {
            const form = this.getOpenCatForm();
            const grams = form ? parseFloat(document.getElementById(Constants.ID.weight(form.id)).value) : 0;
            if (!(grams > 0)) {
                localStorage.removeItem(Constants.STORAGE.OPEN_CAT);
                return;
            }
            localStorage.setItem(Constants.STORAGE.OPEN_CAT, JSON.stringify({
                number: form.querySelector('.number').textContent.trim(),
                weight: document.getElementById(Constants.ID.weightEntry(form.id)).value,
                unit: this.formManager.getWeightUnit(form.id)
            }));
        } catch (e) {
            // localStorage unavailable; the calculator just won't offer the weight
        }
    }

    /**
     * Firefox on Android lays the PDF out at the landscape width requested by
     * @page but outputs portrait sheets, clipping the right-hand cards. Print
     * portrait there instead, two cards across.
     */
    setupPrintOrientation() {
        const ua = navigator.userAgent;
        if (!/Android/.test(ua) || !/Firefox\//.test(ua)) return;
        document.documentElement.classList.add('print-portrait');
        const style = document.createElement('style');
        style.media = 'print';
        style.textContent = '@page { size: portrait; }';
        document.head.appendChild(style);
    }

    /**
     * iOS 27 silently ignores window.print() in home-screen web apps (it works in
     * Safari tabs). The OS version in the UA is frozen at 18_x since iOS 26, but
     * the Version/NN token is accurate in both Safari and standalone mode.
     */
    isPrintBlockedInStandalone() {
        if (window.navigator.standalone !== true) return false;
        const match = navigator.userAgent.match(/Version\/(\d+)/);
        return match !== null && parseInt(match[1], 10) >= 27;
    }

    /** Opened from a Home Screen icon rather than in a browser tab. */
    isHomeScreenApp() {
        return window.navigator.standalone === true ||
            window.matchMedia('(display-mode: standalone)').matches;
    }

    /**
     * Download the page and its files again, past the browser's saved copies,
     * then reload. Cats are kept: they live in localStorage, not in those copies.
     */
    async getLatestVersion() {
        if (this.updating) return;
        this.updating = true;
        const menuBtn = document.getElementById('nav-menu-btn');
        const originalText = menuBtn.textContent;
        menuBtn.textContent = 'Updating…';

        // 'reload' skips the saved copy and replaces it with the new one
        const download = async (url) => {
            const response = await fetch(url, { cache: 'reload' });
            if (!response.ok) throw new Error(`${response.status} for ${url}`);
            return response.text();
        };

        try {
            this.autoSaveFormData();
            this.urlStateManager.updateUrlNow();

            // Copies are saved per address: refresh the one the icon opens as
            // well as the current one, which carries the cats after the "?"
            const startUrl = new URL('./', window.location.href).href;
            const [html] = await Promise.all([startUrl, window.location.href].map(download));
            const page = new DOMParser().parseFromString(html, 'text/html');
            const files = Array.from(page.querySelectorAll('script[src], link[rel="stylesheet"]'))
                .map(el => new URL(el.getAttribute('src') || el.getAttribute('href'), startUrl))
                .filter(url => url.origin === window.location.origin);
            await Promise.all(files.map(url => download(url.href)));

            const version = (doc) => doc.querySelector('footer small a')?.textContent;
            if (version(page) === version(document)) {
                alert(`You already have the latest version (${version(document)}).`);
            }
            window.location.reload();
        } catch (e) {
            console.error('Could not get the latest version:', e);
            alert('Couldn\'t get the latest version. Check your internet connection and try again.');
            menuBtn.textContent = originalText;
            this.updating = false;
        }
    }

    /** 1-based card positions of these cats (what handlePrint carries to Safari). */
    positionsOf(kittenIds) {
        return Array.from(document.querySelectorAll('.kitten-form'))
            .map((form, index) => kittenIds.has(form.id) ? index + 1 : null)
            .filter(position => position !== null);
    }

    /** Print straight away with one cat; otherwise let the user pick which cats. */
    openPrint() {
        if (document.querySelectorAll('.kitten-form').length > 1) {
            this.printManager.openPicker();
        } else {
            this.handlePrint();
        }
    }

    /**
     * @param {Set<string>} [kittenIds] - Cats to print (all when omitted)
     * @param {number[]} [positions] - Their 1-based card positions, carried to Safari
     */
    handlePrint(kittenIds = null, positions = null) {
        if (!this.isPrintBlockedInStandalone()) {
            if (kittenIds) {
                this.printManager.applySelection(kittenIds);
            } else {
                this.printManager.clearSelection();
            }
            window.print();
            return;
        }

        const openInSafari = confirm(
            'Printing doesn\'t work from the Home Screen app on this version of iOS.\n\n' +
            'Open this intake in Safari to print?'
        );
        if (!openInSafari) return;

        // Home-screen apps don't share storage with Safari, so carry the data over
        // in the share URL. Copy it first so there's a fallback if the redirect fails.
        // Positions rather than ids: Safari rebuilds the cats as kitten-1..N.
        this.urlStateManager.updateUrlNow();
        const printUrl = new URL(window.location.href);
        if (positions) {
            printUrl.searchParams.set(this.urlStateManager.printParamKey, positions.join('.'));
        }
        const url = printUrl.toString();
        const copied = this.copyTextSync(url);

        // x-safari- forces Safari even for in-scope URLs, but only accepts https
        // (plain-http local testing gets "address is invalid").
        if (window.location.protocol === 'https:') {
            window.location.href = `x-safari-${url}`;
        } else {
            alert(copied
                ? 'Link copied. Paste it into Safari to print.'
                : 'Couldn\'t copy the link. Use Share Link, then open it in Safari.');
        }
    }

    /** Synchronous copy via a hidden textarea — works outside secure contexts
     *  (navigator.clipboard is undefined on plain http) and within the tap gesture. */
    copyTextSync(text) {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        const success = document.execCommand('copy');
        document.body.removeChild(textarea);
        return success;
    }

    async handleShare() {
        const menuBtn = document.getElementById('nav-menu-btn');
        const originalText = menuBtn.textContent;

        const showFeedback = (message) => {
            menuBtn.textContent = message;
            setTimeout(() => { menuBtn.textContent = originalText; }, 1500);
        };

        try {
            // URL is already up-to-date, just copy it
            await navigator.clipboard.writeText(window.location.href);
            showFeedback('Copied!');
        } catch (e) {
            // Fallback for older browsers
            showFeedback(this.copyTextSync(window.location.href) ? 'Copied!' : 'Failed');
        }
    }

    // Auto-save helper function
    autoSaveFormData() {
        if (window.localStorageManager) {
            localStorageManager.saveFormData();
        }
        // Update URL in real-time for instant sharing
        if (this.urlStateManager) {
            this.urlStateManager.updateUrlRealtime();
        }
    }

    // Clear all data function with confirmation
    clearAllData(confirmMessage) {
        const hasData = document.querySelectorAll('.kitten-form').length > 0;

        if (!hasData) {
            alert('No data to clear.');
            return;
        }

        const confirmed = confirm(confirmMessage ||
            'Are you sure you want to clear all cat data?\n\n' +
            'This cannot be undone.'
        );
        
        if (confirmed) {
            // Clear localStorage
            if (window.localStorageManager) {
                localStorageManager.clearFormData();
            }

            // Clear temporary shared state if viewing one
            if (this.urlStateManager.isTemporaryStateLoaded()) {
                try {
                    sessionStorage.removeItem(this.urlStateManager.backupStorageKey);
                    sessionStorage.removeItem(this.urlStateManager.loadedStateKey);
                } catch (e) { /* ignore */ }
                this.hideSharedUrlBanner();
            }

            // Clear all forms from DOM
            const container = document.getElementById('kittens-container');
            if (container) {
                container.innerHTML = '';
            }

            // Reset application state
            this.appState.setKittens([]);
            this.appState.setKittenCounter(0);

            // Hide results section
            document.getElementById('results-section').style.display = 'none';

            // Reset intake date to today (also updates the print header)
            AppState.setIntakeDate(AppState.todayISO());
            AppState.setChecklistStart(null);

            // Add fresh kitten form (this also updates URL)
            this.formManager.addKitten();

            // Update button states
            this.resultsDisplay.updateHeaderButtons();

            // Update URL to reflect cleared state
            this.urlStateManager.updateUrlNow();
        }
    }

    /**
     * Get current application state
     * @returns {object} Current application state
     */
    getState() {
        return this.appState.getState();
    }

    /**
     * Reset the application to initial state
     */
    reset() {
        this.appState.setKittens([]);
        this.appState.setKittenCounter(0);
        
        const container = document.getElementById('kittens-container');
        if (container) {
            container.innerHTML = '';
        }
        
        document.getElementById('results-section').style.display = 'none';
        this.formManager.addKitten();
        this.resultsDisplay.updateHeaderButtons();
    }
}

// Initialize the application
document.addEventListener('DOMContentLoaded', () => {
    new MainApp();
});

// Export to global namespace
window.MainApp = MainApp;