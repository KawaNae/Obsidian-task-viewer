import { HANDLE_GRIP_CLASS } from '../../../interaction/drag/constants';

export type ResizePosition = 'top' | 'bottom' | 'left' | 'right';
/** A corner of the card, or `right`: a strip down the card's right edge, all of it the grip (a board's card). */
export type MovePosition = 'top-right' | 'bottom-right' | 'bottom-left' | 'right';

/**
 * Handle DOM 生成の共通ユーティリティ。Strategy 各実装はここを呼ぶだけで、
 * 「resize/move の生成方法」自体は 1 箇所に集約される。
 *
 * 生成された要素は `taskEl` に直接 append される。位置決めは CSS が
 * `position: absolute` + edge offset で行うため、生成順は表示順に影響しない。
 *
 * handle はタスクの名前を持たない。drag はつかんだ handle のカードから名前を
 * 読む（`grabAt`）。カードは読み直しをまたいで残るので、handle に刻んだ
 * 名前は古くなりうる。
 */
export const HandleRenderer = {
    createResize(taskEl: HTMLElement, position: ResizePosition, icon: string): void {
        const container = taskEl.createDiv(`task-card__handle task-card__handle--resize-${position}`);
        const btn = container.createDiv(HANDLE_GRIP_CLASS);
        btn.setText(icon);
    },

    createMove(taskEl: HTMLElement, position: MovePosition): void {
        const container = taskEl.createDiv(`task-card__handle task-card__handle--move task-card__handle--move-${position}`);
        const btn = container.createDiv(HANDLE_GRIP_CLASS);
        btn.setText('::');
    },
};
