import type { IndexReads } from '../../services/core/TaskIndex';
import type { SelectionHost } from './SelectionHost';
import { HANDLE_GRIP_CLASS } from '../drag/constants';

/**
 * View 横断の selection lifecycle を集約する controller。
 *
 * 責務:
 *   1. background-tap でタスク以外をタッチしたときの selection 解除
 *   2. UI 経由のタスク削除に追従した selection クリア
 *
 * selection state とその表示（`.is-selected` とハンドル）は HandleManager
 * だけが持つ — 本 controller はその薄いファサード兼イベント窓口に徹する。
 */
export class SelectionController {
    constructor(private readonly handleManager: SelectionHost) {}

    /**
     * container 上の `pointerdown` を監視し、タスクカード外への入力で selection
     * を解除する。`.task-card__handle-btn` 上の入力は drag handler が処理する
     * のでスキップ。
     *
     * `click` event ではなく `pointerdown` を聞く理由:
     *   1. drag 完了時にブラウザが発火する合成 click は **発火する保証が無い**。
     *      drag 開始時の pointerdown.preventDefault によって iOS WebKit など
     *      では合成 click が抑制される。click ベースだと合成 click 抑制を
     *      検知できず、別途 kill 機構（旧 armSyntheticClickKill）が必要に
     *      なるが leak リスクを抱える。
     *   2. iOS Safari は cursor:pointer を持たない要素への 1 回目の tap で
     *      click を発火させない仕様がある（hover/focus simulation として
     *      消費される）。pointerdown は touch から直接発火するのでこの
     *      影響を受けない。
     *   3. drag 後の合成 click は **pointerdown を発火しない**（合成
     *      mouseevent のみ）。よって drag 完了の release target が背景でも
     *      synthetic click による誤 deselect は構造的に発生しない。
     */
    attachBackgroundClick(container: HTMLElement): void {
        container.addEventListener('pointerdown', this.onContainerClick);
    }

    /**
     * 選択中のタスクの名前が終わったら（索引の削除の通知。自分の削除、外の
     * 編集、ノートの削除）selection をクリアする。
     * 戻り値は購読解除 callback (`view.unload` 等で呼ぶ)。
     */
    attachDeleteListener(index: Pick<IndexReads, 'onTaskDeleted'>): () => void {
        return index.onTaskDeleted((deletedId) => {
            if (this.handleManager.getSelectedTaskId() === deletedId) {
                this.handleManager.selectTask(null);
            }
        });
    }

    private readonly onContainerClick = (e: PointerEvent): void => {
        const target = e.target as HTMLElement;
        if (target.closest(`.${HANDLE_GRIP_CLASS}`)) return;
        if (!target.closest('.task-card')) {
            if (this.handleManager.getSelectedTaskId()) {
                this.handleManager.selectTask(null);
            }
        }
    };
}
