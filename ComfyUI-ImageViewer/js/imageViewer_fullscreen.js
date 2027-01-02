// Only the 2D Viewer uses viewport fullscreen. The exit control travels with
// the picture, including when its panel lives in a separate window.
const ICON_ENTER = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
const ICON_EXIT  = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';

// How long the exit button stays up after the pointer last moved.
const EXIT_BTN_IDLE_MS = 2000;

export const FullscreenMixin = {

    canFullscreen() {
        const kind = this._tabSpaceKind(this.activeTab);
        return (!kind || kind === "viewer") && !this.isViewTab();
    },

    /** Make the Viewer header and viewport exit buttons. */
    _initFullscreen() {
        if (!this.viewport) return;

        const btn = this.viewport.ownerDocument.createElement("button");
        btn.id = "fullscreen-btn";
        btn.className = "sprite-icon";
        btn.hidden = !this.canFullscreen();
        btn.onclick = () => this.toggleFullscreen();
        this.fullscreenBtn = btn;

        // Over the canvas, so it is there to click while the transport is not.
        let exit = this.viewport.querySelector('.fs-exit-btn');
        if (!exit) {
            exit = document.createElement('button');
            exit.className = 'fs-exit-btn';
            exit.innerHTML = ICON_EXIT;
            exit.title = 'Exit full screen (Esc)';
            this.viewport.appendChild(exit);
        }
        // Not a pan or a tool stroke on the canvas behind it.
        exit.onpointerdown = (e) => e.stopPropagation();
        exit.onmousedown   = (e) => e.stopPropagation();
        exit.onclick = (e) => { e.stopPropagation(); this.toggleFullscreen(false); };
        this._fsExitBtn = exit;

        // The event is fired at the element itself (and bubbles to its
        // document), so listening on the viewport follows it into the popout.
        this.viewport.addEventListener('fullscreenchange', () => this._onFullscreenChange());
        this.viewport.addEventListener('mousemove', () => this._fsPointerMoved());
        this._syncFullscreenButton();
    },

    /** Whether the canvas is full screen right now. */
    isFullscreen() {
        if (!this.viewport) return false;
        try {
            const root = this.viewport.getRootNode();
            return !!root && root.fullscreenElement === this.viewport;
        } catch (e) { return false; }
    },

    /** Into full screen and out again; `force` true / false asks for one of them. */
    async toggleFullscreen(force) {
        if (!this.viewport) return;
        const on   = this.isFullscreen();
        const want = (force === undefined) ? !on : !!force;
        if (want === on || (want && !this.canFullscreen())) return;
        const doc = this.viewport.ownerDocument || document;
        try {
            if (want) {
                if (!this.viewport.requestFullscreen) throw new Error('Fullscreen API not available');
                await this.viewport.requestFullscreen({ navigationUI: 'hide' });
            } else if (doc.fullscreenElement) {
                await doc.exitFullscreen();
            }
        } catch (e) {
            console.warn('imageViewer: full screen refused', e);
        }
    },

    _onFullscreenChange() {
        const on = this.isFullscreen();
        this._syncFullscreenButton();
        if (on && !this.canFullscreen()) return this.toggleFullscreen(false);
        if (on) this._fsPointerMoved();
        else {
            clearTimeout(this._fsIdleTimer);
            this.viewport.classList.remove('fs-pointer');
        }
        // A picture's zoom is relative to its fit in the viewport (1 = fitted), so
        // it scales with the box by itself and the user's zoom and pan are kept;
        // only the side-by-side compare is sized in pixels, and is fitted again.
        // The 3D view, Paint and the tools' overlays follow the viewport with
        // ResizeObservers of their own.
        const win = (this._viewerWindow && this._viewerWindow()) || window;
        win.requestAnimationFrame(() => {
            if (this._modelMode || this._paintOn) return;
            try {
                if (this.isComparing && this.sliderMode === 'contact') this.fitView();
                else this.updateTransform();
            } catch (e) {}
        });
    },

    _syncFullscreenButton() {
        const on = this.isFullscreen();
        if (this.fullscreenBtn) {
            this.fullscreenBtn.innerHTML = on ? ICON_EXIT : ICON_ENTER;
            this.fullscreenBtn.title = on ? 'Exit full screen (Esc)' : 'Full screen (Shift+F)';
            this.fullscreenBtn.setAttribute("aria-label", this.fullscreenBtn.title);
            this.fullscreenBtn.classList.toggle('active', on);
        }
    },

    /** The exit button shows while the pointer moves, and goes after it rests. */
    _fsPointerMoved() {
        if (!this.isFullscreen()) return;
        this.viewport.classList.add('fs-pointer');
        clearTimeout(this._fsIdleTimer);
        this._fsIdleTimer = setTimeout(() => this.viewport.classList.remove('fs-pointer'), EXIT_BTN_IDLE_MS);
    },
};
