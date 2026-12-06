/**
 * PDF Share Module - "Share PDF" menu actions
 * Builds the same records + checklist the printout has, as a PDF made in the
 * page, and hands it to the system share sheet (Slack, Messages, Files…).
 * Skips the print dialog, which iOS 27 home-screen apps can't open at all.
 *
 * How: html2canvas draws a copy of the page with the @media print rules
 * switched on, and jsPDF slices that picture into upright Letter pages,
 * breaking between cards and tables where it can. Both libraries live in
 * js/vendor and are loaded on first use, so the app's start-up is unchanged.
 */

class PdfShareManager {
    constructor(appState, printManager) {
        this.appState = appState;
        this.printManager = printManager;
        this.busy = false;
        this.pending = null; // { file } waiting for a tap on Share
        this.failed = false;  // the sheet's button offers printing instead
        // Set by MainApp: print the same cats the normal way
        this.onPrintFallback = null;
        this.lastKittenIds = null;

        this.sheet = document.getElementById('share-sheet');
        this.backdrop = document.getElementById('share-sheet-backdrop');
        this.status = document.getElementById('share-sheet-status');
        this.shareBtn = document.getElementById('share-sheet-share');

        this.shareBtn.addEventListener('click', () => {
            if (this.failed) {
                this.closeSheet();
                if (this.onPrintFallback) this.onPrintFallback(this.lastKittenIds);
            } else {
                this.sharePending();
            }
        });
        this.backdrop.addEventListener('click', () => this.closeSheet());
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.sheet.classList.contains('open')) this.closeSheet();
        });
    }

    // Layout of the PDF: upright Letter with half-inch margins, like Safari's
    // printout. The content is laid out 720 CSS px wide (7.5 in at 96 px/in, the
    // width Safari prints at) inside a 900 px wide window, so the phone layout
    // (max-width: 768px) never kicks in.
    static CONTENT_WIDTH_PX = 720;
    static WINDOW_WIDTH_PX = 900;
    static PAGE = { widthIn: 8.5, heightIn: 11, marginIn: 0.5 };
    // iOS Safari can't hold a canvas bigger than ~16.7M pixels; stay under it
    static MAX_CANVAS_PIXELS = 15000000;
    static LIBS = [
        'js/vendor/html2canvas-1.4.1-patched.min.js',
        'js/vendor/jspdf-4.2.1.umd.min.js'
    ];

    /**
     * Make the PDF for these cats and open the share sheet with it.
     * @param {Set<string>|null} kittenIds - Cats to include (all when null)
     */
    async share(kittenIds = null) {
        if (this.busy) return;
        const forms = Array.from(document.querySelectorAll(`.${Constants.CSS.KITTEN_FORM}`));
        if (forms.length === 0) {
            alert('Add a cat first.');
            return;
        }

        this.busy = true;
        this.pending = null;
        this.lastKittenIds = kittenIds;
        this.openSheet('Making PDF…');

        let pdf;
        try {
            await this.loadLibraries();
            AppState.updateDateTime();
            if (kittenIds) {
                this.printManager.applySelection(kittenIds);
            } else {
                this.printManager.clearSelection();
            }
            pdf = await this.buildPdf(forms.filter(form => !kittenIds || kittenIds.has(form.id)));
        } catch (e) {
            console.error('Could not make the PDF:', e);
            this.showError('Couldn\'t make the PDF.', e);
            return;
        } finally {
            this.printManager.clearSelection();
            this.busy = false;
        }

        this.pending = pdf;

        // Opening the share sheet needs a recent tap; making the PDF can take
        // longer than the browser allows, so if it's refused, ask for one more tap.
        try {
            await this.openShareSheet(pdf);
            this.closeSheet();
        } catch (e) {
            this.showReady();
        }
    }

    /** Share the PDF that's waiting (from the sheet's Share button). */
    async sharePending() {
        if (!this.pending) return;
        try {
            await this.openShareSheet(this.pending);
            this.closeSheet();
        } catch (e) {
            if (e && e.name !== 'AbortError') console.warn('Share failed:', e);
        }
    }

    /**
     * Hand the PDF to the system share sheet, or download it where file
     * sharing isn't supported (most desktop browsers).
     */
    async openShareSheet({ file }) {
        // The file alone: a message would be sent along with it (in Slack, say)
        const data = { files: [file] };
        if (navigator.canShare && navigator.canShare(data)) {
            await navigator.share(data);
            return;
        }
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    // ==========================================
    // PDF Building
    // ==========================================

    /** Load html2canvas and jsPDF once, in order. */
    loadLibraries() {
        if (!this._libraries) {
            this._libraries = PdfShareManager.LIBS.reduce((chain, src) => chain.then(() =>
                new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.src = src;
                    script.onload = resolve;
                    script.onerror = () => reject(new Error(`Couldn't load ${src}`));
                    document.head.appendChild(script);
                })
            ), Promise.resolve());
            this._libraries.catch(() => { this._libraries = null; });
        }
        return this._libraries;
    }

    /**
     * @param {HTMLElement[]} forms - The included cats' forms, in order
     * @returns {Promise<{file: File}>}
     */
    async buildPdf(forms) {
        const { CONTENT_WIDTH_PX, WINDOW_WIDTH_PX, PAGE, MAX_CANVAS_PIXELS } = PdfShareManager;
        const contentWidthIn = PAGE.widthIn - 2 * PAGE.marginIn;
        const pxPerIn = CONTENT_WIDTH_PX / contentWidthIn;
        const pageHeightPx = Math.floor((PAGE.heightIn - 2 * PAGE.marginIn) * pxPerIn);
        let breaks = null;
        let blocks = [];
        let contentHeight = 0;
        let renderWidth = CONTENT_WIDTH_PX;

        const options = {
            backgroundColor: '#ffffff',
            logging: false,
            scale: 2,
            windowWidth: WINDOW_WIDTH_PX,
            width: CONTENT_WIDTH_PX,
            scrollX: 0,
            scrollY: 0,
            ignoreElements: (el) => el.classList && (
                el.classList.contains('print-sheet') || el.classList.contains('print-sheet-backdrop') ||
                el.classList.contains('page-zoom-sheet') || el.classList.contains('page-zoom-backdrop')
            ),
            // Runs on html2canvas's copy of the page, before it is drawn: switch
            // the print styles on, then measure where pages may break. html2canvas
            // reads scale and height from these options only after this returns.
            onclone: async (doc) => {
                await PdfShareManager.enablePrintStyles(doc);
                doc.documentElement.style.setProperty('--page-zoom', '1');
                // A little room so glyphs at the very edge (the "C" of the
                // heading) aren't clipped by the picture's border
                doc.body.style.padding = '6px'; // keep in step with padding below
                doc.body.style.boxSizing = 'border-box';
                doc.body.style.width = `${CONTENT_WIDTH_PX}px`;
                doc.body.style.margin = '0';

                const top = (el) => el.getBoundingClientRect().top + doc.defaultView.scrollY;
                const visible = (el) => el.getClientRects().length > 0;
                const tops = (selector, keep = () => true) => Array.from(doc.querySelectorAll(selector))
                    .filter(el => visible(el) && keep(el)).map(top).sort((a, b) => a - b);
                const sectionsFirstTable = (table) => {
                    const section = table.closest('.result-section');
                    return section && Array.from(section.querySelectorAll('.checklist-table')).find(visible) === table;
                };

                // Prefer breaking between cards and tables (like the printout's
                // break-inside: avoid); inside a block taller than a page, between rows.
                // A section's first table stays with the section's heading, and a
                // table's header row stays with its first day.
                breaks = {
                    strong: tops('.kitten-form, .result-section, .checklist-table', (el) =>
                        !el.matches('.checklist-table') || !sectionsFirstTable(el)),
                    weak: tops('.result-item, .dose-section-header, tr', (el) =>
                        !el.matches('tr') || Boolean(el.querySelector('td') &&
                            el.previousElementSibling?.querySelector('td'))),
                    // Where the printout always starts a new page (the checklist)
                    forced: tops('#foster-checklist, #print-foster-checklist', (el) => {
                        const style = doc.defaultView.getComputedStyle(el);
                        return style.breakBefore === 'page' || style.pageBreakBefore === 'always';
                    })
                };
                // Where each block sits and how far right it reaches: a checklist
                // with many cats can be wider than the page, and the page it lands
                // on gets shrunk to fit, like Safari's printout does.
                const padding = 6;
                blocks = Array.from(doc.querySelectorAll('h2.print-only, .kitten-form, .result-section, .checklist-table'))
                    .filter(visible).map(el => {
                        const rect = el.getBoundingClientRect();
                        return { top: top(el), bottom: rect.bottom + doc.defaultView.scrollY,
                            right: Math.ceil(rect.right + doc.defaultView.scrollX + padding) };
                    });
                renderWidth = Math.max(CONTENT_WIDTH_PX, ...blocks.map(b => b.right));
                contentHeight = Math.ceil(doc.body.getBoundingClientRect().bottom + doc.defaultView.scrollY);
                options.width = renderWidth;
                options.height = contentHeight;
                options.scale = Math.min(2, Math.sqrt(MAX_CANVAS_PIXELS / (renderWidth * contentHeight)));
            }
        };

        // html2canvas draws from a hidden frame inside the live page, and Safari
        // applies the live page's CSS zoom (Page Zoom) to everything in that
        // frame, which html2canvas can't account for: text comes out the wrong
        // size and in the wrong place. So draw with Page Zoom at 100% for a moment.
        const root = document.documentElement;
        const savedZoom = root.style.getPropertyValue('--page-zoom');
        const zoomed = (parseFloat(getComputedStyle(document.body).zoom) || 1) !== 1;
        const scrollRatio = window.scrollY / Math.max(1, root.scrollHeight - window.innerHeight);
        if (zoomed) root.style.setProperty('--page-zoom', '1');
        let canvas;
        try {
            canvas = await window.html2canvas(document.body, options);
        } finally {
            if (zoomed) {
                root.style.setProperty('--page-zoom', savedZoom);
                window.scrollTo(0, scrollRatio * Math.max(0, root.scrollHeight - window.innerHeight));
            }
        }
        const scale = canvas.width / renderWidth;

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'in', format: 'letter' });
        this.paginate(contentHeight, pageHeightPx, CONTENT_WIDTH_PX, breaks, blocks).forEach(([start, end, width], i) => {
            const slice = document.createElement('canvas');
            slice.width = Math.ceil(width * scale);
            slice.height = Math.ceil((end - start) * scale);
            const ctx = slice.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, slice.width, slice.height);
            ctx.drawImage(canvas, 0, Math.floor(start * scale), slice.width, slice.height,
                0, 0, slice.width, slice.height);

            if (i > 0) pdf.addPage();
            // A page wider than the content width is shrunk to fit across
            pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG',
                PAGE.marginIn, PAGE.marginIn, contentWidthIn, (end - start) * contentWidthIn / width);
            slice.width = slice.height = 0; // free the memory now (iOS is tight)
        });
        canvas.width = canvas.height = 0;

        const heading = document.querySelector('h2.print-only')?.textContent || 'Cat Intake';
        const names = forms.map((form, index) => {
            const name = document.getElementById(Constants.ID.name(form.id))?.value.trim();
            return name || `Cat ${form.querySelector('.number')?.textContent || index + 1}`;
        });
        pdf.setProperties({ title: heading });

        const date = AppState.getIntakeDate();
        const pad = (n) => String(n).padStart(2, '0');
        const shortDate = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${String(date.getFullYear()).slice(-2)}`;
        const who = names.length <= 3 ? names.join(', ') : `${names.length} cats`;
        const fileName = `Cat Intake ${shortDate} - ${who}`.replace(/[\\/:*?"<>|]/g, '') + '.pdf';

        return {
            file: new File([pdf.output('blob')], fileName, { type: 'application/pdf' })
        };
    }

    /**
     * Switch on css/print.css (linked with media="print") in html2canvas's copy
     * of the page, and wait until it has applied. Changing the link's media
     * works anywhere, including pages opened as files, where the browser won't
     * let scripts read stylesheet rules.
     */
    static async enablePrintStyles(doc) {
        const links = Array.from(doc.querySelectorAll('link[rel~="stylesheet"][media="print"]'));
        if (links.length === 0) throw new Error('Print stylesheet not found');
        await Promise.all(links.map(link => new Promise((resolve, reject) => {
            link.media = 'all';
            if (link.sheet) return resolve();
            link.addEventListener('load', resolve, { once: true });
            link.addEventListener('error', () => reject(new Error(`Couldn't load ${link.href}`)), { once: true });
        })));
    }

    /**
     * Split the page into [start, end, width] slices that fit a page, cutting
     * where the printout forces a new page, else at the last card/table edge
     * that fits, else the last row edge, else anywhere.
     * A slice holding something wider than the content width is that wide (it
     * gets shrunk to fit across), so it can also hold proportionally more height.
     */
    paginate(totalHeight, pageHeight, contentWidth, breaks, blocks) {
        const widthOf = (start, end) => Math.max(contentWidth, ...blocks
            .filter(b => b.top < end && b.bottom > start).map(b => b.right));
        const lastFit = (list, y, limit) => list.filter(b => b > y + 20 && b <= limit).pop();
        const pages = [];
        let y = 0;
        while (totalHeight - y > 1) {
            let width = contentWidth;
            let cut;
            // Widening a page lets it hold more, which may bring in something
            // wider still; a few rounds settle it.
            for (let round = 0; round < 4; round++) {
                const limit = y + pageHeight * width / contentWidth;
                const forced = breaks.forced.find(b => b > y + 20 && b <= limit);
                cut = forced ?? (limit >= totalHeight ? totalHeight
                    : lastFit(breaks.strong, y, limit) ?? lastFit(breaks.weak, y, limit) ?? limit);
                const needed = widthOf(y, cut);
                if (needed <= width) break;
                width = needed;
            }
            pages.push([y, cut, Math.max(width, widthOf(y, cut))]);
            y = cut;
        }
        return pages;
    }

    // ==========================================
    // Sheet
    // ==========================================

    openSheet(message) {
        this.failed = false;
        this.shareBtn.textContent = 'Share PDF';
        this.status.textContent = message;
        this.shareBtn.style.display = "";
        this.shareBtn.disabled = true;
        this.sheet.classList.add('open');
        this.backdrop.classList.add('open');
    }

    showReady() {
        this.status.textContent = 'PDF ready';
        this.shareBtn.style.display = "";
        this.shareBtn.disabled = false;
    }

    /** Show the message, with the technical reason in small print to pass on. */
    showError(message, error) {
        this.failed = true;
        this.status.textContent = message;
        if (error) {
            const detail = document.createElement('small');
            detail.className = 'share-sheet-detail';
            detail.textContent = String(error.message || error);
            this.status.append(document.createElement('br'), detail);
        }
        this.shareBtn.textContent = 'Print Instead';
        this.shareBtn.style.display = "";
        this.shareBtn.disabled = false;
    }

    closeSheet() {
        if (this.busy) return;
        this.sheet.classList.remove('open');
        this.backdrop.classList.remove('open');
        this.pending = null;
    }
}

// Export to global namespace
window.PdfShareManager = PdfShareManager;
