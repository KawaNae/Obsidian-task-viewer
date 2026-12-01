import type { DragContext, PointerRouter } from './DragStrategy';
import { DragSession } from './DragSession';
import { HANDLE_GRIP_CLASS } from './constants';

/**
 * View が直接保持する drag 系の facade。どの面のドラッグにも共通の殻で、
 * 面ごとの違いは context の型 `C` と、外から渡される router だけが持つ。
 *
 * 責務は 3 つに絞られている:
 *   1. DOM (`context.container`) に listener を bind / unbind する (lifecycle ownership)
 *   2. popout window 切替時の document swap (ownerDocument 変更追従)
 *   3. 掴む handle への touchstart で、ブラウザのスクロールと Obsidian の
 *      gesture を止める
 *
 * pointerdown の解析 / Strategy 生成は面の router（`makeRouter` が作る）、
 * active gesture の lifecycle (start/move/up、行の確認とドラッグの保留) は
 * `DragSession` に委譲。
 */
export class DragHandler<C extends DragContext> {
    private readonly container: HTMLElement;
    private readonly session: DragSession<C>;
    private readonly router: PointerRouter;

    private currentDoc: Document;

    private readonly boundPointerDown: (e: PointerEvent) => void;
    private readonly boundPointerMove: (e: PointerEvent) => void;
    private readonly boundPointerUp: (e: PointerEvent) => void;
    private readonly boundTouchStart: (e: TouchEvent) => void;
    private readonly boundTouchMove: (e: TouchEvent) => void;
    private readonly boundPointerCancel: () => void;

    constructor(context: C, makeRouter: (session: DragSession<C>) => PointerRouter) {
        this.container = context.container;
        this.session = new DragSession(context);
        this.router = makeRouter(this.session);

        this.boundPointerDown = this.onPointerDown.bind(this);
        this.boundPointerMove = this.onPointerMove.bind(this);
        this.boundPointerUp = this.onPointerUp.bind(this);
        this.boundTouchStart = this.onTouchStart.bind(this);
        this.boundTouchMove = this.onTouchMove.bind(this);
        this.boundPointerCancel = this.onPointerCancel.bind(this);

        this.container.addEventListener('pointerdown', this.boundPointerDown);
        this.container.addEventListener('touchstart', this.boundTouchStart, { capture: true, passive: false });
        this.container.addEventListener('touchmove', this.boundTouchMove, { passive: false });

        this.currentDoc = this.container.ownerDocument || document;
        this.currentDoc.addEventListener('pointermove', this.boundPointerMove);
        this.currentDoc.addEventListener('pointerup', this.boundPointerUp);
        // pointercancel / lostpointercapture: the UA can steal a touch/pen drag
        // (system gesture, palm rejection, scroll takeover). Treat as a gesture
        // terminal so cleanup runs (no leak: stuck is-drag-hidden / auto-scroll).
        this.currentDoc.addEventListener('pointercancel', this.boundPointerCancel);
        this.currentDoc.addEventListener('lostpointercapture', this.boundPointerCancel);
    }

    destroy(): void {
        // A drag the view closes on is ended like any other (`DragSession.end`).
        this.session.cancel();
        this.container.removeEventListener('pointerdown', this.boundPointerDown);
        this.container.removeEventListener('touchstart', this.boundTouchStart, { capture: true });
        this.container.removeEventListener('touchmove', this.boundTouchMove);
        this.currentDoc.removeEventListener('pointermove', this.boundPointerMove);
        this.currentDoc.removeEventListener('pointerup', this.boundPointerUp);
        this.currentDoc.removeEventListener('pointercancel', this.boundPointerCancel);
        this.currentDoc.removeEventListener('lostpointercapture', this.boundPointerCancel);
    }

    private onPointerDown(e: PointerEvent): void {
        // popout window 切替時に doc が変わるので、move/up listener を再取り付け。
        const newDoc = this.container.ownerDocument || document;
        if (newDoc !== this.currentDoc) {
            this.currentDoc.removeEventListener('pointermove', this.boundPointerMove);
            this.currentDoc.removeEventListener('pointerup', this.boundPointerUp);
            this.currentDoc.removeEventListener('pointercancel', this.boundPointerCancel);
            this.currentDoc.removeEventListener('lostpointercapture', this.boundPointerCancel);
            this.currentDoc = newDoc;
            this.currentDoc.addEventListener('pointermove', this.boundPointerMove);
            this.currentDoc.addEventListener('pointerup', this.boundPointerUp);
            this.currentDoc.addEventListener('pointercancel', this.boundPointerCancel);
            this.currentDoc.addEventListener('lostpointercapture', this.boundPointerCancel);
        }
        this.router.handle(e);
    }

    private onPointerMove(e: PointerEvent): void {
        if (!this.session.isActive()) return;
        e.preventDefault();
        this.session.handleMove(e);
    }

    private async onPointerUp(e: PointerEvent): Promise<void> {
        if (!this.session.isActive()) return;
        e.preventDefault();
        await this.session.handleUp(e);
    }

    private onPointerCancel(): void {
        if (!this.session.isActive()) return;
        this.session.cancel();
    }

    /**
     * Capture-phase touchstart handler.
     * On a drag handle: stops propagation (blocks Obsidian's gesture recognizers)
     * and cancels the native scroll-gesture decision before WebKit/Blink lock it in.
     */
    private onTouchStart(e: TouchEvent): void {
        const target = e.target as HTMLElement;
        if (target.closest(`.${HANDLE_GRIP_CLASS}`)) {
            e.stopPropagation();
            // WebKit/Blink finalize the scroll-gesture decision at touchstart;
            // dynamic touchAction='none' in pointerdown arrives too late.
            if (e.cancelable) e.preventDefault();
        }
    }

    private onTouchMove(e: TouchEvent): void {
        if (this.session.isActive()) {
            e.preventDefault(); // browser gesture recognition を touch event レベルで遮断
        }
    }
}
