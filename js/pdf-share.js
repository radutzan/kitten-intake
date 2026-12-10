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
        let words = [];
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
                words = PdfShareManager.collectText(doc, options.ignoreElements);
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
            PdfShareManager.addTextLayer(pdf, words, start, end, contentWidthIn / width, PAGE.marginIn);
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
     * Where each piece of visible text sits in html2canvas's copy of the page,
     * so the PDF can carry it as invisible text over the picture: that's what
     * lets people select, copy and search it (the picture alone is only pixels).
     * Returns runs of text that sit on one line, in page px.
     */
    static collectText(doc, ignoreElements) {
        const win = doc.defaultView;
        const runs = [];
        const skip = (el) => {
            for (let node = el; node && node !== doc.body; node = node.parentElement) {
                if (ignoreElements(node)) return true;
            }
            return false;
        };
        const add = (text, rect, style, fromField = false) => {
            text = text.replace(/\s+/g, ' ').trim();
            if (!text || rect.width < 1 || rect.height < 1) return;
            runs.push({
                text,
                x: rect.left + win.scrollX,
                top: rect.top + win.scrollY,
                width: rect.width,
                height: rect.height,
                fontPx: parseFloat(style.fontSize) || 12,
                fromField
            });
        };

        // Text in the page itself: a whole text node when it sits on one line,
        // else word by word (each word's own box)
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
        const range = doc.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            if (!parent || !node.textContent.trim() || parent.closest('script, style, select, textarea, option')) continue;
            const style = win.getComputedStyle(parent);
            if (style.visibility === 'hidden' || skip(parent)) continue;
            range.selectNodeContents(node);
            const rects = range.getClientRects();
            if (rects.length === 0) continue;
            if (rects.length === 1) {
                add(node.textContent, rects[0], style);
                continue;
            }
            const re = /\S+/g;
            let match;
            while ((match = re.exec(node.textContent))) {
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                const box = range.getBoundingClientRect();
                add(match[0], box, style);
            }
        }

        // What's typed into fields: html2canvas draws their values, which
        // aren't text in the page
        doc.querySelectorAll('input, textarea, select').forEach(field => {
            if (field.getClientRects().length === 0 || skip(field)) return;
            const style = win.getComputedStyle(field);
            if (style.visibility === 'hidden') return;
            let value;
            if (field.tagName === 'SELECT') {
                value = field.selectedOptions[0]?.textContent || '';
            } else if (/^(checkbox|radio|button|submit|reset|hidden|file|range|color|image)$/i.test(field.type)) {
                return;
            } else {
                value = field.value;
            }
            if (!value.trim()) return;
            const rect = field.getBoundingClientRect();
            const padLeft = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.borderLeftWidth) || 0);
            const fontPx = parseFloat(style.fontSize) || 12;
            // One line, centred in the box, starting after the padding
            const lines = field.tagName === 'TEXTAREA' ? value.split('\n') : [value];
            const lineHeight = parseFloat(style.lineHeight) || fontPx * 1.2;
            const padTop = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.borderTopWidth) || 0);
            lines.forEach((line, i) => {
                const top = field.tagName === 'TEXTAREA'
                    ? rect.top + padTop + i * lineHeight
                    : rect.top + (rect.height - lineHeight) / 2;
                add(line, { left: rect.left + padLeft, top, width: Math.max(1, rect.width - 2 * padLeft), height: lineHeight }, style, true);
            });
        });
        return runs;
    }

    /**
     * Lay the text of one page slice over its picture, invisible, sized and
     * stretched to cover the same spot as the drawn text.
     * @param {number} k - Inches per page px on this page
     */
    static addTextLayer(pdf, runs, start, end, k, margin) {
        pdf.setFont('helvetica', 'normal');
        runs.forEach(run => {
            const middle = run.top + run.height / 2;
            if (middle < start || middle >= end) return;
            // The built-in PDF font only knows Western characters; drop the rest
            // (checkbox symbols and the like)
            const text = run.text.normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
                .replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '').trim();
            if (!text) return;
            const fontPt = run.fontPx * k * 72;
            pdf.setFontSize(fontPt);
            const naturalWidth = pdf.getTextWidth(text);
            const fieldWidth = run.width * k;
            // Fields can be wider than what's typed in them; don't stretch those
            const targetWidth = run.fromField ? Math.min(naturalWidth, fieldWidth) : fieldWidth;
            const horizontalScale = naturalWidth > 0 ? Math.min(3, Math.max(0.3, targetWidth / naturalWidth)) : 1;
            // Baseline: a text box's baseline sits about 80% of the way down it;
            // a field's line is centred in the field
            const baseline = run.fromField
                ? run.top + (run.height - run.fontPx) / 2 + run.fontPx * 0.8
                : run.top + run.height * 0.8;
            pdf.text(text, margin + run.x * k, margin + (baseline - start) * k, {
                renderingMode: 'invisible',
                horizontalScale
            });
        });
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
