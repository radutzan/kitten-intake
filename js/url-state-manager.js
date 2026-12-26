/**
 * URL State Manager - Encodes/decodes form state to/from URL parameters
 * Supports temporary loading of shared URLs with eject-to-restore functionality
 *
 * Format: ?k=VERSION<sep>name<sep>weight<sep>microchip<sep>flags<sep>...
 *   (Version 5 [current]: separator is '~', 4 segments per kitten, 5-char flags
 *    adding nexgard status and drontal type)
 *   (Version 4 legacy: separator is '~' — RFC 3986 unreserved, never percent-encoded
 *    by clients like Slack/iMessage. 4 segments per kitten, 4-char flags.)
 *   (Version 3 legacy: separator is '|', 4 segments per kitten)
 *   (Version 2 legacy: separator is '|', 3 segments per kitten — no microchip)
 *   (Version 1 legacy: separator is '|', 3 segments per kitten, 2-char flags)
 *
 * Version 2/3/4/5 bitfield layout (27 bits, encoded as 5 base64url chars in v5,
 * 4 chars in v2-4 where bits 22+ didn't exist and decode to 0):
 *   Bits 0-1:   sex (0=unknown, 1=female, 2=male)
 *   Bit 2:      topical (0=revolution, 1=advantage)
 *   Bits 3-4:   ringwormStatus (0=not-scanned, 1=negative, 2=positive, 3=inconclusive)
 *   Bits 5-6:   panacurDays (0=1, 1=3, 2=5)
 *   Bit 7:      ponazurilDays (0=1, 1=3)
 *   Bits 8-9:   flea status (0=skip, 1=todo, 2=delay, 3=done)
 *   Bits 10-11: capstar status (0=skip, 1=todo, 2=done)
 *   Bits 12-13: panacur status (0=skip, 1=todo, 2=done)
 *   Bits 14-15: ponazuril status (0=skip, 1=todo, 2=done)
 *   Bits 16-17: drontal status (0=skip, 1=todo, 2=done)
 *   Bits 18-19: pyrantel status (0=skip, 1=todo, 2=done)
 *   Bits 20-21: fvrcpStatus (0=unknown, 1=vaccinated, 2=not-vaccinated)
 *   Bits 22-23: nexgard status (0=skip, 1=todo, 2=done) [v5+]
 *   Bit 24:     drontalType (0=droncit, 1=drontal) [v5+]
 *   Bits 25-26: hair (0=dsh, 1=dmh, 2=dlh) [v5; older links decode to dsh]
 *
 * Version 1 (legacy, decode-only) bitfield layout (11 bits, 2 base64url chars):
 *   Bits 0-1:  topical (0=revolution, 1=advantage, 2=none)
 *   Bit 2:     fleaGiven (0=given/checked, 1=not given/unchecked)
 *   Bits 3-4:  ringwormStatus (0=not-scanned, 1=negative, 2=positive)
 *   Bits 5-6:  panacurDays (0=1, 1=3, 2=5)
 *   Bit 7:     ponazurilDays (0=1, 1=3)
 *   Bit 8:     day1Given.panacur
 *   Bit 9:     day1Given.ponazuril
 *   Bit 10:    day1Given.drontal
 */

class UrlStateManager {
    constructor() {
        this.version = 5;
        this.paramKey = 'k';
        this.dateParamKey = 'd'; // Session intake date (YYYY-MM-DD)
        this.printParamKey = 'p'; // Cats picked to print (1-based positions, e.g. 1.3.4)
        this.customMedsParamKey = 'm'; // Added medications
        this.backupStorageKey = 'cat-intake-form-backup';
        this.loadedStateKey = 'cat-intake-url-loaded';
        this.ownUrlKey = 'cat-intake-own-url';

        // Separator selection per version. v4+ uses '~' (safe across
        // messengers that percent-encode '|'). v1-v3 kept '|' for decode.
        this.sepForVersion = { 1: '|', 2: '|', 3: '|', 4: '~', 5: '~' };
        this.currentSep = this.sepForVersion[this.version];

        // Base64url alphabet (RFC 4648 - URL safe)
        this.b64Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

        // Enum mappings for version 2
        this.v2 = {
            sex: ['unknown', 'female', 'male'],
            topical: ['revolution', 'advantage'],
            ringwormStatus: ['not-scanned', 'negative', 'positive', 'inconclusive'],
            panacurDays: ['1', '3', '5'],
            ponazurilDays: ['1', '3'],
            fleaStatus: ['skip', 'todo', 'delay', 'done'],
            medStatus: ['skip', 'todo', 'done'],
            fvrcpStatus: ['unknown', 'vaccinated', 'not-vaccinated'],
            drontalType: ['droncit', 'drontal'],
            hair: ['dsh', 'dmh', 'dlh']
        };

        // Enum mappings for version 1 (legacy decode-only)
        this.v1 = {
            topical: ['revolution', 'advantage', 'none'],
            ringwormStatus: ['not-scanned', 'negative', 'positive'],
            panacurDays: ['1', '3', '5'],
            ponazurilDays: ['1', '3']
        };

        // Debounce timer for real-time URL updates
        this._updateTimer = null;
        this._updateDelay = 300; // ms
    }

    /**
     * Update URL in real-time (debounced)
     * Call this on every form change
     */
    updateUrlRealtime() {
        // Don't update URL while viewing temporary shared state
        if (this.isTemporaryStateLoaded()) return;

        // Debounce to avoid excessive URL updates
        clearTimeout(this._updateTimer);
        this._updateTimer = setTimeout(() => {
            this._doUpdateUrl();
        }, this._updateDelay);
    }

    /**
     * Immediately update URL (no debounce)
     */
    updateUrlNow() {
        if (this.isTemporaryStateLoaded()) return;
        clearTimeout(this._updateTimer);
        this._doUpdateUrl();
    }

    _doUpdateUrl() {
        const encoded = this._encodeCurrentState();
        if (encoded) {
            const url = new URL(window.location.href);
            url.search = `?${this.paramKey}=${encoded}&${this.dateParamKey}=${AppState.getIntakeDateISO()}${this._customMedsQuery()}`;
            window.history.replaceState({}, '', url.toString());
            // Mark this URL as generated by this session so reloads
            // don't mistakenly treat it as a shared link
            try { sessionStorage.setItem(this.ownUrlKey, encoded); } catch (e) {}
        } else {
            this.clearUrlState();
        }
    }

    /**
     * "&m=…" for the added medications, or '' when there are none.
     */
    _customMedsQuery() {
        if (!window.CustomMeds) return '';
        const value = CustomMeds.encodeForUrl();
        return value ? `&${this.customMedsParamKey}=${encodeURIComponent(value)}` : '';
    }

    /**
     * Read a medication's combined enabled+status from the DOM
     * Returns 'skip' if disabled, otherwise the status radio value
     */
    /**
     * Encode a name segment. encodeURIComponent leaves '~' alone, so
     * explicitly escape it to guarantee it can't collide with the v4
     * separator even if someone puts a tilde in a kitten's name.
     */
    _encodeNameSegment(name) {
        return encodeURIComponent(name).replace(/~/g, '%7E');
    }

    _getMedStatusFromDom(kittenId, med) {
        const toggle = document.getElementById(`${kittenId}-${med}-enabled`);
        if (toggle && !toggle.checked) return 'skip';
        const radio = document.querySelector(`input[name="${kittenId}-${med}-status"]:checked`);
        return radio ? radio.value : 'todo';
    }

    _encodeCurrentState() {
        const kittenForms = document.querySelectorAll('.kitten-form');
        if (kittenForms.length === 0) return null;

        const parts = [this.version.toString()];
        let hasAnyData = false;

        kittenForms.forEach(form => {
            const kittenId = form.id;

            const name = document.getElementById(`${kittenId}-name`)?.value.trim() || '';
            const weight = document.getElementById(`${kittenId}-weight`)?.value || '';
            const microchip = document.getElementById(Constants.ID.microchip(kittenId))?.value.trim() || '';

            if (name || weight) hasAnyData = true;

            const kitten = {
                sex: document.querySelector(`input[name="${kittenId}-sex"]:checked`)?.value || 'unknown',
                hair: document.querySelector(`input[name="${kittenId}-hair"]:checked`)?.value || 'dsh',
                topical: document.querySelector(`input[name="${kittenId}-topical"]:checked`)?.value || 'revolution',
                drontalType: document.querySelector(`input[name="${kittenId}-drontal-type"]:checked`)?.value || 'droncit',
                ringwormStatus: document.querySelector(`input[name="${kittenId}-ringworm-status"]:checked`)?.value || 'not-scanned',
                fvrcpStatus: document.querySelector(`input[name="${kittenId}-fvrcp-status"]:checked`)?.value || 'unknown',
                panacurDays: document.querySelector(`input[name="${kittenId}-panacur"]:checked`)?.value || '5',
                ponazurilDays: document.querySelector(`input[name="${kittenId}-ponazuril"]:checked`)?.value || '3',
                fleaStatus: this._getMedStatusFromDom(kittenId, 'flea'),
                capstarStatus: this._getMedStatusFromDom(kittenId, 'capstar'),
                panacurStatus: this._getMedStatusFromDom(kittenId, 'panacur'),
                ponazurilStatus: this._getMedStatusFromDom(kittenId, 'ponazuril'),
                drontalStatus: this._getMedStatusFromDom(kittenId, 'drontal'),
                nexgardStatus: this._getMedStatusFromDom(kittenId, 'nexgard'),
                pyrantelStatus: this._getMedStatusFromDom(kittenId, 'pyrantel')
            };

            const flags = this.encodeFlagsV2(kitten);
            parts.push(this._encodeNameSegment(name), weight, microchip, flags);
        });

        // Don't encode URL state if no kitten has a name or weight entered
        if (!hasAnyData) return null;

        return parts.join(this.currentSep);
    }

    /**
     * Encode a number to base64url
     */
    toBase64Url(num, chars = 2) {
        let result = '';
        for (let i = 0; i < chars; i++) {
            result += this.b64Chars[num & 63];
            num >>= 6;
        }
        return result;
    }

    /**
     * Decode base64url back to a number
     */
    fromBase64Url(str) {
        let num = 0;
        for (let i = str.length - 1; i >= 0; i--) {
            num = (num << 6) | this.b64Chars.indexOf(str[i]);
        }
        return num;
    }

    /**
     * Encode flags for a single kitten (version 2)
     */
    encodeFlagsV2(kitten) {
        let bits = 0;

        // Bits 0-1: sex
        const sexIndex = this.v2.sex.indexOf(kitten.sex);
        bits |= (sexIndex >= 0 ? sexIndex : 0);

        // Bit 2: topical type
        const topicalIndex = this.v2.topical.indexOf(kitten.topical);
        bits |= (topicalIndex >= 0 ? topicalIndex : 0) << 2;

        // Bits 3-4: ringwormStatus
        const ringwormIndex = this.v2.ringwormStatus.indexOf(kitten.ringwormStatus);
        bits |= (ringwormIndex >= 0 ? ringwormIndex : 0) << 3;

        // Bits 5-6: panacurDays (1, 3, or 5)
        const panacurDaysIndex = this.v2.panacurDays.indexOf(kitten.panacurDays);
        bits |= (panacurDaysIndex >= 0 ? panacurDaysIndex : 2) << 5; // default 5d

        // Bit 7: ponazurilDays (1 or 3)
        const ponazurilDaysIndex = this.v2.ponazurilDays.indexOf(kitten.ponazurilDays);
        bits |= (ponazurilDaysIndex >= 0 ? ponazurilDaysIndex : 1) << 7; // default 3d

        // Bits 8-9: flea status (4 values: skip/todo/delay/done)
        const fleaIndex = this.v2.fleaStatus.indexOf(kitten.fleaStatus);
        bits |= (fleaIndex >= 0 ? fleaIndex : 1) << 8;

        // Bits 10-11: capstar status
        const capstarIndex = this.v2.medStatus.indexOf(kitten.capstarStatus);
        bits |= (capstarIndex >= 0 ? capstarIndex : 1) << 10;

        // Bits 12-13: panacur status
        const panacurIndex = this.v2.medStatus.indexOf(kitten.panacurStatus);
        bits |= (panacurIndex >= 0 ? panacurIndex : 1) << 12;

        // Bits 14-15: ponazuril status
        const ponazurilIndex = this.v2.medStatus.indexOf(kitten.ponazurilStatus);
        bits |= (ponazurilIndex >= 0 ? ponazurilIndex : 1) << 14;

        // Bits 16-17: drontal status
        const drontalIndex = this.v2.medStatus.indexOf(kitten.drontalStatus);
        bits |= (drontalIndex >= 0 ? drontalIndex : 1) << 16;

        // Bits 18-19: pyrantel status
        const pyrantelIndex = this.v2.medStatus.indexOf(kitten.pyrantelStatus);
        bits |= (pyrantelIndex >= 0 ? pyrantelIndex : 1) << 18;

        // Bits 20-21: fvrcpStatus
        const fvrcpIndex = this.v2.fvrcpStatus.indexOf(kitten.fvrcpStatus);
        bits |= (fvrcpIndex >= 0 ? fvrcpIndex : 0) << 20;

        // Bits 22-23: nexgard status [v5+]
        const nexgardIndex = this.v2.medStatus.indexOf(kitten.nexgardStatus);
        bits |= (nexgardIndex >= 0 ? nexgardIndex : 1) << 22;

        // Bit 24: drontalType [v5+]
        const drontalTypeIndex = this.v2.drontalType.indexOf(kitten.drontalType);
        bits |= (drontalTypeIndex >= 0 ? drontalTypeIndex : 0) << 24;

        // Bits 25-26: hair length [v5; unused bits before, so old links read as dsh]
        const hairIndex = this.v2.hair.indexOf(kitten.hair);
        bits |= (hairIndex >= 0 ? hairIndex : 0) << 25;

        return this.toBase64Url(bits, 5);
    }

    /**
     * Decode flags for a single kitten (version 2)
     * Returns data in localStorage v2.0 format
     */
    decodeFlagsV2(flagStr) {
        const bits = this.fromBase64Url(flagStr);

        const fleaStatus = this.v2.fleaStatus[(bits >> 8) & 0x3] || 'todo';
        const capstarStatus = this.v2.medStatus[(bits >> 10) & 0x3] || 'todo';
        const panacurStatus = this.v2.medStatus[(bits >> 12) & 0x3] || 'todo';
        const ponazurilStatus = this.v2.medStatus[(bits >> 14) & 0x3] || 'todo';
        const drontalStatus = this.v2.medStatus[(bits >> 16) & 0x3] || 'todo';
        const pyrantelStatus = this.v2.medStatus[(bits >> 18) & 0x3] || 'todo';
        // v2-4 flags have no bits 22+, so these decode to skip/droncit there
        const nexgardStatus = this.v2.medStatus[(bits >> 22) & 0x3] || 'skip';
        const drontalType = this.v2.drontalType[(bits >> 24) & 0x1] || 'droncit';

        // Topical is 'none' equivalent when flea is skipped
        const topicalValue = this.v2.topical[(bits >> 2) & 0x1] || 'revolution';

        return {
            sex: this.v2.sex[bits & 0x3] || 'unknown',
            hair: this.v2.hair[(bits >> 25) & 0x3] || 'dsh',
            topical: topicalValue,
            drontalType,
            ringwormStatus: this.v2.ringwormStatus[(bits >> 3) & 0x3] || 'not-scanned',
            fvrcpStatus: this.v2.fvrcpStatus[(bits >> 20) & 0x3] || 'unknown',
            panacurDays: this.v2.panacurDays[(bits >> 5) & 0x3] || '5',
            ponazurilDays: this.v2.ponazurilDays[(bits >> 7) & 0x1] || '3',
            medications: {
                flea: { enabled: fleaStatus !== 'skip', status: fleaStatus === 'skip' ? 'todo' : fleaStatus },
                capstar: { enabled: capstarStatus !== 'skip', status: capstarStatus === 'skip' ? 'todo' : capstarStatus },
                panacur: { enabled: panacurStatus !== 'skip', status: panacurStatus === 'skip' ? 'todo' : panacurStatus },
                ponazuril: { enabled: ponazurilStatus !== 'skip', status: ponazurilStatus === 'skip' ? 'todo' : ponazurilStatus },
                drontal: { enabled: drontalStatus !== 'skip', status: drontalStatus === 'skip' ? 'todo' : drontalStatus },
                nexgard: { enabled: nexgardStatus !== 'skip', status: nexgardStatus === 'skip' ? 'todo' : nexgardStatus },
                pyrantel: { enabled: pyrantelStatus !== 'skip', status: pyrantelStatus === 'skip' ? 'todo' : pyrantelStatus }
            }
        };
    }

    /**
     * Decode flags for a single kitten (version 1 - legacy)
     * Converts old format to localStorage v2.0 format
     */
    decodeFlagsV1(flagStr) {
        const bits = this.fromBase64Url(flagStr);

        const topicalRaw = this.v1.topical[bits & 0x3] || 'revolution';
        const fleaGiven = ((bits >> 2) & 0x1) === 0;
        const panacurDay1Given = !!((bits >> 8) & 0x1);
        const ponazurilDay1Given = !!((bits >> 9) & 0x1);
        const drontalDay1Given = !!((bits >> 10) & 0x1);

        // Convert v1 concepts to v2 medication status format
        const fleaSkipped = topicalRaw === 'none';

        return {
            sex: 'unknown',
            hair: 'dsh',
            topical: fleaSkipped ? 'revolution' : topicalRaw,
            drontalType: 'droncit',
            ringwormStatus: this.v1.ringwormStatus[(bits >> 3) & 0x3] || 'not-scanned',
            fvrcpStatus: 'unknown',
            panacurDays: this.v1.panacurDays[(bits >> 5) & 0x3] || '5',
            ponazurilDays: this.v1.ponazurilDays[(bits >> 7) & 0x1] || '3',
            medications: {
                flea: { enabled: !fleaSkipped, status: fleaSkipped ? 'todo' : (fleaGiven ? 'done' : 'todo') },
                capstar: { enabled: true, status: 'todo' },
                panacur: { enabled: true, status: panacurDay1Given ? 'done' : 'todo' },
                ponazuril: { enabled: true, status: ponazurilDay1Given ? 'done' : 'todo' },
                drontal: { enabled: true, status: drontalDay1Given ? 'done' : 'todo' },
                nexgard: { enabled: false, status: 'todo' },
                pyrantel: { enabled: true, status: 'todo' }
            }
        };
    }

    /**
     * Encode current form state to URL string
     * Returns the full URL with encoded state
     */
    encodeToUrl() {
        const kittenForms = document.querySelectorAll('.kitten-form');
        if (kittenForms.length === 0) return null;

        const parts = [this.version.toString()];

        kittenForms.forEach(form => {
            const kittenId = form.id;

            const name = document.getElementById(`${kittenId}-name`)?.value.trim() || '';
            const weight = document.getElementById(`${kittenId}-weight`)?.value || '';
            const microchip = document.getElementById(Constants.ID.microchip(kittenId))?.value.trim() || '';

            const kitten = {
                sex: document.querySelector(`input[name="${kittenId}-sex"]:checked`)?.value || 'unknown',
                hair: document.querySelector(`input[name="${kittenId}-hair"]:checked`)?.value || 'dsh',
                topical: document.querySelector(`input[name="${kittenId}-topical"]:checked`)?.value || 'revolution',
                drontalType: document.querySelector(`input[name="${kittenId}-drontal-type"]:checked`)?.value || 'droncit',
                ringwormStatus: document.querySelector(`input[name="${kittenId}-ringworm-status"]:checked`)?.value || 'not-scanned',
                fvrcpStatus: document.querySelector(`input[name="${kittenId}-fvrcp-status"]:checked`)?.value || 'unknown',
                panacurDays: document.querySelector(`input[name="${kittenId}-panacur"]:checked`)?.value || '5',
                ponazurilDays: document.querySelector(`input[name="${kittenId}-ponazuril"]:checked`)?.value || '3',
                fleaStatus: this._getMedStatusFromDom(kittenId, 'flea'),
                capstarStatus: this._getMedStatusFromDom(kittenId, 'capstar'),
                panacurStatus: this._getMedStatusFromDom(kittenId, 'panacur'),
                ponazurilStatus: this._getMedStatusFromDom(kittenId, 'ponazuril'),
                drontalStatus: this._getMedStatusFromDom(kittenId, 'drontal'),
                nexgardStatus: this._getMedStatusFromDom(kittenId, 'nexgard'),
                pyrantelStatus: this._getMedStatusFromDom(kittenId, 'pyrantel')
            };

            const flags = this.encodeFlagsV2(kitten);
            parts.push(this._encodeNameSegment(name), weight, microchip, flags);
        });

        const encoded = parts.join(this.currentSep);
        const url = new URL(window.location.href);
        url.search = `?${this.paramKey}=${encoded}${this._customMedsQuery()}`;

        return url.toString();
    }

    /**
     * Decode URL parameter to form data structure
     * Returns data compatible with LocalStorageManager.restoreFormData()
     * Supports both v1 (legacy) and v2 URLs
     */
    decodeFromUrl(urlString = window.location.href) {
        const url = new URL(urlString);
        const encoded = url.searchParams.get(this.paramKey);

        if (!encoded) return null;

        // Detect separator from the character right after the version digit.
        // Version is always a single ASCII digit, so encoded[1] is the separator.
        const sep = this.sepForVersion[encoded[0]] || encoded[1];
        const parts = encoded.split(sep);
        if (parts.length < 4) return null; // At least version + 1 kitten (name, weight, flags)

        const version = parseInt(parts[0]);
        if (version < 1 || version > 5) {
            console.warn(`Unknown URL state version: ${version}`);
            return null;
        }

        // v3+: 4 parts per kitten (name, weight, microchip, flags)
        // v1/v2: 3 parts per kitten (name, weight, flags)
        const partsPerKitten = version >= 3 ? 4 : 3;
        const kittens = {};
        const activeKittens = [];
        let kittenIndex = 1;

        for (let i = 1; i < parts.length; i += partsPerKitten) {
            if (i + partsPerKitten - 1 >= parts.length) break;

            const name = decodeURIComponent(parts[i]);
            const weight = parts[i + 1];
            let microchip = '';
            let flagStr;

            if (version >= 3) {
                microchip = parts[i + 2];
                flagStr = parts[i + 3];
            } else {
                flagStr = parts[i + 2];
            }

            const flags = version >= 2
                ? this.decodeFlagsV2(flagStr)
                : this.decodeFlagsV1(flagStr);

            const kittenId = `kitten-${kittenIndex}`;
            activeKittens.push(kittenId);

            kittens[kittenId] = {
                name,
                weight,
                microchip,
                ...flags
            };

            kittenIndex++;
        }

        if (activeKittens.length === 0) return null;

        // Added medications travel as a separate param, one list per cat
        if (window.CustomMeds) {
            const customMeds = CustomMeds.decodeFromUrl(url.searchParams.get(this.customMedsParamKey));
            activeKittens.forEach((kittenId, index) => {
                kittens[kittenId].customMeds = customMeds[index] || [];
            });
        }

        // Session intake date travels as a separate param (absent in older links)
        const intakeDate = url.searchParams.get(this.dateParamKey);

        return {
            appState: {
                kittenCounter: kittenIndex - 1,
                intakeDate: /^\d{4}-\d{2}-\d{2}$/.test(intakeDate || '') ? intakeDate : null,
                activeKittens
            },
            kittens
        };
    }

    /**
     * Check if current URL has encoded state
     */
    hasUrlState() {
        const url = new URL(window.location.href);
        return url.searchParams.has(this.paramKey);
    }

    /**
     * Read and strip the print selection added when the iOS Home Screen app hands
     * printing off to Safari, so a reload doesn't reopen the picker
     * @returns {number[]|null} 1-based cat positions
     */
    takePrintSelection() {
        const url = new URL(window.location.href);
        const value = url.searchParams.get(this.printParamKey);
        if (value === null) return null;

        url.searchParams.delete(this.printParamKey);
        window.history.replaceState({}, '', url.toString());

        const positions = value.split('.').map(Number).filter(n => Number.isInteger(n) && n > 0);
        return positions.length > 0 ? positions : null;
    }

    /**
     * Clear state from URL without reloading
     */
    clearUrlState() {
        const url = new URL(window.location.href);
        url.searchParams.delete(this.paramKey);
        url.searchParams.delete(this.dateParamKey);
        url.searchParams.delete(this.customMedsParamKey);
        window.history.replaceState({}, '', url.toString());
    }

    // ========================================
    // Temporary Load / Eject Functionality
    // ========================================

    /**
     * Check if we're currently viewing a temporarily loaded URL state
     */
    isTemporaryStateLoaded() {
        try {
            return sessionStorage.getItem(this.loadedStateKey) === 'true';
        } catch (e) {
            return false;
        }
    }

    /**
     * Backup current localStorage data before loading URL state
     */
    backupCurrentState() {
        try {
            const currentData = localStorage.getItem('cat-intake-form-data');
            if (currentData) {
                sessionStorage.setItem(this.backupStorageKey, currentData);
            }
            sessionStorage.setItem(this.loadedStateKey, 'true');
            return true;
        } catch (e) {
            console.warn('Failed to backup current state:', e);
            return false;
        }
    }

    /**
     * Check if there's a backup available to restore
     */
    hasBackup() {
        try {
            return sessionStorage.getItem(this.backupStorageKey) !== null;
        } catch (e) {
            return false;
        }
    }

    /**
     * Get info about the backed up state (for UI display)
     */
    getBackupInfo() {
        try {
            const backup = sessionStorage.getItem(this.backupStorageKey);
            if (!backup) return null;

            const data = JSON.parse(backup);
            const kittenCount = data.data?.appState?.activeKittens?.length || 0;
            const timestamp = data.timestamp ? new Date(data.timestamp) : null;

            return {
                kittenCount,
                timestamp,
                formattedTime: timestamp ? timestamp.toLocaleString() : 'Unknown'
            };
        } catch (e) {
            return null;
        }
    }

    /**
     * Eject the temporary URL state and restore the backed up data
     * Returns true if successful
     */
    ejectAndRestore() {
        try {
            const backup = sessionStorage.getItem(this.backupStorageKey);

            // Clear the URL state
            this.clearUrlState();

            // Clear temporary state flag
            sessionStorage.removeItem(this.loadedStateKey);

            if (backup) {
                // Restore the backed up localStorage data
                localStorage.setItem('cat-intake-form-data', backup);
                sessionStorage.removeItem(this.backupStorageKey);

                // Reload the page to restore the form
                window.location.reload();
                return true;
            } else {
                // No backup - just clear and reload with empty form
                localStorage.removeItem('cat-intake-form-data');
                window.location.reload();
                return true;
            }
        } catch (e) {
            console.warn('Failed to eject and restore:', e);
            return false;
        }
    }

    /**
     * Keep the URL state as the new permanent state
     * Clears the backup and saves URL state to localStorage
     */
    keepUrlState() {
        try {
            // Clear the backup
            sessionStorage.removeItem(this.backupStorageKey);
            sessionStorage.removeItem(this.loadedStateKey);

            // Clear URL parameter (data is now in localStorage via auto-save)
            this.clearUrlState();

            // Trigger a save to localStorage
            if (window.localStorageManager) {
                window.localStorageManager.saveFormData();
            }

            return true;
        } catch (e) {
            console.warn('Failed to keep URL state:', e);
            return false;
        }
    }

    /**
     * Load URL state temporarily, backing up current data first
     * Call this on page load when URL has state parameter
     */
    loadTemporarily() {
        if (!this.hasUrlState()) return false;

        const urlData = this.decodeFromUrl();
        if (!urlData) return false;

        // Backup current localStorage data
        this.backupCurrentState();

        // The actual form restoration will be handled by the app
        // This just prepares the backup
        return urlData;
    }

    /**
     * Check if the current page load is a reload (vs fresh navigation)
     */
    isPageReload() {
        try {
            const navEntries = performance.getEntriesByType('navigation');
            if (navEntries.length > 0) {
                return navEntries[0].type === 'reload';
            }
            // Fallback for older browsers
            if (performance.navigation) {
                return performance.navigation.type === 1; // TYPE_RELOAD
            }
        } catch (e) {
            // If API not available, fall back to state comparison
        }
        return false;
    }

    /**
     * Compare URL state with localStorage state
     * Returns true if they represent the same data
     */
    urlMatchesLocalStorage() {
        try {
            const urlData = this.decodeFromUrl();
            if (!urlData) return false;

            const saved = localStorage.getItem('cat-intake-form-data');
            if (!saved) return false;

            const payload = JSON.parse(saved);
            const localData = payload.data;
            if (!localData) return false;

            // Compare intake dates (only when the link carries one)
            if (urlData.appState.intakeDate && urlData.appState.intakeDate !== localData.appState.intakeDate) {
                return false;
            }

            // Compare kitten counts
            if (urlData.appState.activeKittens.length !== localData.appState.activeKittens.length) {
                return false;
            }

            // Compare each kitten's data
            for (const kittenId of urlData.appState.activeKittens) {
                const urlKitten = urlData.kittens[kittenId];
                const localKitten = localData.kittens[kittenId];

                if (!localKitten) return false;

                // Compare key fields
                if (urlKitten.name !== localKitten.name) return false;
                if ((urlKitten.microchip || '') !== (localKitten.microchip || '')) return false;
                if (urlKitten.weight !== localKitten.weight) return false;
                if (urlKitten.sex !== (localKitten.sex || 'unknown')) return false;
                if ((urlKitten.hair || 'dsh') !== (localKitten.hair || 'dsh')) return false;
                if (urlKitten.topical !== localKitten.topical) return false;
                if ((urlKitten.drontalType || 'droncit') !== (localKitten.drontalType || 'droncit')) return false;
                if (urlKitten.panacurDays !== localKitten.panacurDays) return false;
                if (urlKitten.ponazurilDays !== localKitten.ponazurilDays) return false;
                if (urlKitten.ringwormStatus !== localKitten.ringwormStatus) return false;
                if ((urlKitten.fvrcpStatus || 'unknown') !== (localKitten.fvrcpStatus || 'unknown')) return false;

                // Compare added medications
                if (window.CustomMeds &&
                    JSON.stringify(urlKitten.customMeds || []) !== JSON.stringify(localKitten.customMeds || [])) {
                    return false;
                }

                // Compare medication states
                if (urlKitten.medications && localKitten.medications) {
                    for (const med of Constants.MEDICATIONS) {
                        const urlMed = urlKitten.medications[med];
                        const localMed = localKitten.medications[med];
                        if (!urlMed || !localMed) continue;
                        if (urlMed.enabled !== localMed.enabled) return false;
                        if (urlMed.status !== localMed.status) return false;
                    }
                }
            }

            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Determine if URL state should be treated as a shared link
     * Returns false if this is a reload of the user's own data
     */
    isSharedLink() {
        if (!this.hasUrlState()) return false;

        // If already viewing a shared form, it's still shared on reload
        if (this.isTemporaryStateLoaded()) return true;

        // If this session previously generated this exact URL, it's own data
        // (handles reloads reliably without brittle data comparison)
        try {
            const url = new URL(window.location.href);
            const currentEncoded = url.searchParams.get(this.paramKey);
            const ownEncoded = sessionStorage.getItem(this.ownUrlKey);
            if (currentEncoded && currentEncoded === ownEncoded) {
                return false;
            }
        } catch (e) {}

        // If URL matches localStorage (even on fresh nav), it's own data
        // This handles the case of opening own link in same browser
        if (this.urlMatchesLocalStorage()) {
            return false;
        }

        // Otherwise, treat as shared link
        return true;
    }

    /**
     * Copy shareable URL to clipboard
     * Returns true if successful
     */
    async copyShareUrl() {
        const url = this.encodeToUrl();
        if (!url) return false;

        try {
            await navigator.clipboard.writeText(url);
            return true;
        } catch (e) {
            console.warn('Failed to copy to clipboard:', e);
            // Fallback for older browsers
            const textarea = document.createElement('textarea');
            textarea.value = url;
            document.body.appendChild(textarea);
            textarea.select();
            const success = document.execCommand('copy');
            document.body.removeChild(textarea);
            return success;
        }
    }

    /**
     * Get a preview of the encoded URL (for display)
     */
    getUrlPreview() {
        const url = this.encodeToUrl();
        if (!url) return null;

        return {
            full: url,
            length: url.length,
            paramOnly: new URL(url).search
        };
    }
}

// Export to global namespace
window.UrlStateManager = UrlStateManager;
