import type { DragStrategy, DateDragContext } from '../DragStrategy';
import { DropReveal, commitAndReveal, type Drop } from '../DropReveal';
import type { Task } from '../../../types';
import { NO_TASK_LOOKUP, toDisplayTask } from '../../../services/display/DisplayTaskConverter';
import { visualDaysOf } from '../../../utils/DayWindow';
import { planUpdates, type DragPlan } from '../DragPlan';
import { heldBy } from '../../../views/taskcard/CardHold';

/**
 * ドラッグストラテジーの基底クラス。
 * 共通の lifecycle / commit / utility を提供する。Ghost 描画は各 Gesture が
 * 自前で {@link GhostRenderer} を保持して行う (旧 updateSplitPreview /
 * previewGhosts は廃止)。
 */
export abstract class BaseDragStrategy implements DragStrategy<DateDragContext> {
    abstract name: string;

    // 共通プロパティ
    protected dragTask: Task | null = null;
    protected dragEl: HTMLElement | null = null;
    /** ドロップ確定時の再可視化ゲート。1 drag = 1 Strategy インスタンス。 */
    protected readonly dropReveal = new DropReveal();
    protected lastHighlighted: HTMLElement | null = null;
    protected hasMoved: boolean = false;
    protected currentContext: DateDragContext | null = null;

    // Grid 系 Gesture (Move/Resize) のみ使用。
    /** Calendar / AllDay どちらの Surface か。due-arrow・cross-view drop など
     *  AllDay 限定の機能がこのフラグで分岐する。 */
    protected isAllDay: boolean = false;
    /** due-arrow 検索対象のコンテナ (AllDay: week-row 要素 / Calendar: drag container)。 */
    protected container: HTMLElement | null = null;

    // 初期位置
    protected initialX: number = 0;
    protected initialY: number = 0;

    // 抽象メソッド
    abstract onDown(e: PointerEvent, task: Task, el: HTMLElement, context: DateDragContext): void;
    abstract onMove(e: PointerEvent, context: DateDragContext): void;
    abstract onUp(e: PointerEvent, context: DateDragContext): Promise<void>;

    /**
     * ハイライトをクリアする
     */
    protected clearHighlight(): void {
        if (this.lastHighlighted) {
            this.lastHighlighted.removeClass('drag-over');
            this.lastHighlighted = null;
        }
    }

    /**
     * 選択状態を復元する
     */
    protected restoreSelection(context: DateDragContext, taskId: string): void {
        context.onTaskClick(taskId);
    }

    /**
     * 1 回の drag 完了で生じる write-back を 1 経路に集約。
     *
     * - `plan === null` → 変更なし、early return
     * - そうでなければ `planUpdates` が visual edits を `materializeRawDates`
     *   で raw に変換し（期限だけのタスクは期限から補った期間を書き起こした
     *   値と合わせ）、索引の生のタスクとの diff だけを `updateTask` に渡す
     * - 書き戻しの後に selection を復元する（segment id が drag で再生成
     *   されるため、再 render 後にも同じ task が selected であるよう保証）
     *
     * 各 finish は visual edits の組み立てに専念し、raw `Partial<Task>` を
     * 直接作らない。視覚日から行の日付への変換は 1 箇所
     * （materializeRawDates）だけが持つ。
     *
     * @returns 実際に書き戻したか。false は「掴んだが値は変わっていない」か
     *          「書き込みが拒否された」＝ファイルは旧ジオメトリのままで、ソース
     *          カードの旧ジオメトリがそのまま正しい、を意味する
     *          （{@link commitAndReveal} の再可視化判断に使う）。拒否の通知は
     *          書き込みの層が行い、索引の写しは書き込みで変わらない。
     */
    protected async commitPlan(context: DateDragContext, plan: DragPlan | null, taskId: string): Promise<boolean> {
        if (!plan) return false;
        const startHour = context.plugin.settings.startHour;
        const raw = context.index.getTask(plan.baseTask.id) ?? plan.baseTask;
        const updates = planUpdates(plan, raw, startHour);
        if (Object.keys(updates).length === 0) return false;
        const { written } = await context.operations.updateTask(taskId, updates);
        this.restoreSelection(context, taskId);
        return written;
    }

    /**
     * 日付のドロップの確定。`plan` を {@link commitPlan} で書き、その後の
     * 順序（gate → 確定ジオメトリ反映 → 再可視化 → ghost 撤去）は、どの面にも
     * 共通の {@link commitAndReveal} が固定する。
     */
    protected commitAndReveal(params: Omit<Drop, 'commit'> & {
        context: DateDragContext;
        plan: DragPlan | null;
        taskId: string;
    }): Promise<void> {
        const { context, plan, taskId, ...drop } = params;
        return commitAndReveal(this.dropReveal, {
            ...drop,
            commit: () => this.commitPlan(context, plan, taskId),
        });
    }


    /**
     * ドラッグ状態をクリーンアップする
     */
    /** Abort the gesture without committing (pointercancel / lost capture). */
    onCancel(): void {
        this.cleanup();
    }

    protected cleanup(): void {
        this.clearHighlight();

        if (this.dragEl) {
            // 再可視化は DropReveal のゲート越し。commit したのに確定ジオメトリを
            // 反映できなかった要素はここでも隠したままにする。
            this.dropReveal.finish([this.dragEl]);
            this.dragEl.style.transform = '';
        }

        this.dragTask = null;
        this.dragEl = null;
        this.currentContext = null;
        this.hasMoved = false;
    }

    /**
     * 移動閾値チェック
     */
    protected checkMoveThreshold(deltaX: number, deltaY: number, threshold: number = 5): boolean {
        if (this.hasMoved) return true;
        if (Math.abs(deltaX) >= threshold || Math.abs(deltaY) >= threshold) {
            this.hasMoved = true;
            return true;
        }
        return false;
    }

    /**
     * Compute inclusive visual date range for a task, matching the renderer's logic.
     */
    protected getVisualDateRange(task: Task, startHour: number): { start: string; end: string } {
        // Date range only depends on the task's own dates; childEntries are irrelevant.
        const dt = toDisplayTask(task, startHour, NO_TASK_LOOKUP);
        if (!dt.drawn) {
            const start = task.startDate || '';
            return { start, end: start };
        }
        const { first, last } = visualDaysOf(dt.drawn, startHour);
        return { start: first, end: last };
    }

    /** The first visual day the card `el` is drawn over (a segment's own part), or null. */
    protected drawnFirstDay(el: HTMLElement, startHour: number): string | null {
        const drawn = heldBy(el)?.task.drawn;
        return drawn ? visualDaysOf(drawn, startHour).first : null;
    }

    /**
     * Split segments (siblings sharing `originalId`) currently rendered for
     * this task, outside the sidebar's frames. Collected on drag start so
     * they can be hidden together with the grabbed element.
     */
    protected collectSplitSiblings(context: DateDragContext, originalId: string): HTMLElement[] {
        const siblings: HTMLElement[] = [];
        context.container.querySelectorAll('.task-card').forEach(segment => {
            if (segment instanceof HTMLElement && heldBy(segment)?.name === originalId && !segment.closest('.tv-sidebar__frames')) {
                siblings.push(segment);
            }
        });
        return siblings;
    }

    /** AllDay の due-arrow 位置更新 (Calendar では .due-arrow が無いので no-op)。Grid 系 Gesture 専用。 */
    protected updateArrowPosition(taskEndGridLine: number): void {
        if (!this.isAllDay) return;
        const taskId = this.dragEl ? heldBy(this.dragEl)?.task.id : undefined;
        if (!taskId || !this.container) return;
        const arrow = this.container.querySelector(`.due-arrow[data-task-id="${taskId}"]`) as HTMLElement;
        if (arrow) {
            arrow.style.gridColumnStart = taskEndGridLine.toString();
            const arrowEnd = parseInt(arrow.style.gridColumnEnd) || 0;
            arrow.style.display = taskEndGridLine >= arrowEnd ? 'none' : '';
        }
    }
}
