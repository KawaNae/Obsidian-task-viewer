import type { App, Menu } from 'obsidian';
import { t } from '../../i18n';
import { type StatusDefinition, type Task } from '../../types';
import { addStatusItems, getStatusLabel } from '../../constants/statusOptions';
import type { FixWrite, UnmetFix } from '../../services/filter/FilterFix';
import { PropertyValues } from '../../services/parsing/utils/PropertyValues';
import type { PluginContext } from '../../PluginContext';
import type { IndexReads } from '../../services/core/TaskIndex';
import { DateFieldGroup } from './fields/DateFieldGroup';
import { PROPERTY_ICONS } from '../../constants/propertyIcons';
import { IssueBoard, type FormIssue, type IssueSlot } from '../form/FormIssue';
import type { DateKey } from './fields/DateFieldGroup';
import type { Written } from '../form/bindField';
import type { CloseAnswer } from '../../views/sharedUI/CloseGate';
import { DraftGuard, type Loss } from '../form/DraftGuard';
import { FormActions } from '../form/FormActions';
import { CreateLine } from './CreateLine';
import { MoveRowsView } from './MoveRowsView';
import type { ClosingPart, FieldGroupContext, HubField, UnsavedField } from './fields/FieldGroupContext';
import { NameField } from './fields/NameField';
import { StatusField } from './fields/StatusField';
import { TagsFieldGroup } from './fields/TagsFieldGroup';
import { StyleFieldGroup } from './fields/StyleFieldGroup';
import { PropertiesFieldGroup } from './fields/PropertiesFieldGroup';
import { hubFindings, lineOfFinding, lockedFields, type FindingField, type HubFinding } from './HubFindings';
import type { HubDraft, HubForm, HubHost, HubPlace, HubShut, PlaceMaker } from './HubHost';
import type { MoveRow } from './MovePlan';
import type { FieldFocus, SelectionOnFocus } from '../../utils/FieldFocus';
import { placeFocus } from '../../views/sharedUI/FocusPlacement';
import { TabStrip } from '../../views/sharedUI/TabStrip';

export type TaskHubFocusField =
    | 'name' | 'status' | 'start' | 'end' | 'due'
    | 'tags' | 'color' | 'linestyle' | 'mask' | 'properties'
    | `property:${string}`
    /** The first field of the place's group (`TaskHubFormDeps.place`). */
    | 'place';

/**
 * The form's two tabs. The basic one holds what a task is made with: the
 * place, then the name, the status and the dates. The details hold what is
 * mostly given by the section or the note: the tags, the colour, the line
 * style, the mask and the properties.
 */
export type HubTab = 'basic' | 'detail';

/** The tab the field named is in. */
export function tabOf(field: TaskHubFocusField): HubTab {
    switch (field) {
        case 'name': case 'status': case 'start': case 'end': case 'due': case 'place':
            return 'basic';
        default:
            return 'detail';
    }
}

/**
 * How the text of each of the hub's fields is met as the focus comes to it,
 * the hub opening on it or its menu asking for it. A date, a time, a line
 * style and a colour are values of fixed shape, retyped whole: their text is
 * selected. A name, a tag, a mask and a property are free texts added to or
 * mended: the caret goes after them, so a key pressed by a slip does not
 * replace them. The status is a button, focused alone.
 */
export function selectionOnFocus(field: TaskHubFocusField): SelectionOnFocus | undefined {
    switch (field) {
        case 'start': case 'end': case 'due':
        case 'linestyle': case 'color':
            return 'all';
        case 'status':
            return undefined;
        default:
            return 'end';
    }
}

export interface TaskHubFormDeps {
    app: App;
    plugin: PluginContext;
    index: IndexReads;
    /** Ask the hub to close, as the user would (`OverlayShell.requestClose`): what a close the user said to go on with does. */
    requestClose?: () => void;
    /**
     * Where the row of buttons goes: the overlay's foot (`OverlayFrame`),
     * which stays in sight below the fields as they scroll.
     */
    foot: HTMLElement;
    /**
     * Builds where the task goes, as the first group of the basic tab,
     * above the name, built before the form's own groups there: its
     * fields are shut only with the whole form (`HubShut.reach`), focused
     * as `'place'`, and typing in them withdraws a close's question as the
     * form's own do. None on a hub that says no place.
     */
    place?: PlaceMaker;
    /** The field the hub opens on: the form is built on its tab. None: the basic tab. */
    opensOn?: TaskHubFocusField;
    /** Whether the focus is in the hub now, on anything but its panel holding it. None: taken as not. */
    hasFocus?: () => boolean;
}

/**
 * タスクハブのプロパティ編集フォーム。
 *
 * 値はホスト（`HubHost`）から読み、フィールド確定（blur / Enter /
 * picker・clear / 選択）ごとに差分だけをホストへ渡す（`HubHost.put`）。
 * いつ、どこへ書くかはホストが決める。Save ボタンは持たない。
 *
 * 欄は `bindField` で値に結ぶ。打った値は欄の codec で読み、読めない値は
 * 欄の下に理由を出して保存しない。外部変更（自分の書き込みの echo を含む）
 * は refresh(fresh) で `BoundField.set` を通して取り込み、イベントを投げない。
 * 打ちかけの字がある欄と IME の変換中の欄は取り込まない — 欄の字が、欄に
 * 最後に入れた値の字と違うかで見分ける。フラグや世代カウンタは持たない。
 *
 * 欄は「基本」と「詳細」の2つのタブ（`TabStrip`）に分けて置く。どの欄が
 * どちらのタブにあるかはフォームが知る（`tabOf`）。初めのタブは開くときの
 * 欄のタブで、欄にフォーカスを置くときは、先にその欄のタブを選ぶ。
 *
 * 誤りと注意は `IssueBoard` が持ち、出どころ（欄の名前、日付の規則、
 * フォームが閉じている理由、書き込みの拒否）ごとに置き換える。出す場所は
 * 欄の行の下と、フォーム全体の文の場所（タブの行の上）である。2つのタブの
 * どちらを見ていても見えるためである。行が日付の規則を破っていれば（規則4
 * など）、開いたときから破れた欄の下に出す。
 *
 * 欄から渡した変更の拒否はホストが言う（`HubForm.sayPut`）。拒まれた欄が
 * 打った値を残すかは、ホストが渡した変更への答えで決める（`HubHost.put`）。
 * ノートへの書き込みが拒まれたら、欄は打った値のまま残り（`bindField`）、
 * もう一度確定すれば新しい版へ書く。理由は後から届くので、フォーム全体の
 * 文の場所に出す。下書き（移動の間の行）が拒んだら、拒んだ理由は下書きの
 * 行にあり、同じ値をもう一度渡しても通らない。そのため拒まれた欄は下書きの
 * 値に戻り、理由はその欄の下に出る。ほかの欄の打ちかけとフォーカスは
 * そのままである。理由の文は、次に下書きが変わるか、移動の間が終わるまで残る。
 *
 * ホストがまだ書いていないもの（`HubHost.draft`）を持つ間は、右のボタン（まだ
 * 書いていないタスクでは [作成]、移動の間の行では [移動]）を押すと何が起きるか
 * （書く先と、その先について気をつけること）と、その書き込みが拒まれた理由
 * （`HubForm.sayWrite`）を、foot のボタンの行の上に出す（`CreateLine`）。押せない理由が、押せないボタンの隣に見える。
 * 書いている間に欄が閉じている理由は、欄についての文なのでフォーム全体の文の場所に出す。
 *
 * 閉じる手順（{@link beforeClose}）: ×、Escape、
 * 外側、下へ払う、戻るのどれも、blur を待たずに打ちかけの欄を明示して保存する。
 * 保存できない値（読めない値、日付の規則に反する値）が残れば閉じずに問い
 * （`DraftGuard`）、[直す] にフォーカスを置く。[捨てて閉じる] はその値を
 * 元に戻し、ほかの欄を保存して閉じる。ホストがまだ書いていないもの（`HubHost.draft`）
 * を持つ間は、閉じると失うのはその全部なので、問いはそのものが持つ文
 * （`HubDraft.discardAsk`）の1種類で、[捨てて閉じる] と [戻る] で答える。保存できない値が
 * あるとき、または欄を保存した後に何か入れていれば問う。保存の後にも問うのは、
 * 名前を打って blur せずに閉じたときに、問わずに名前を失わないためである。
 * [戻る] は保存できない欄に、無ければ名前の欄にフォーカスを置く。どちらの
 * ハブでも、[捨てて閉じる] と答えた後はその閉じる手順の中でもう問わない。
 * 最後に、閉じてよいかをホストに聞く（`HubHost.closing`）。フォームの全部が
 * 止まっている間は、何も保存せず、問わずにホストに聞く。行の値の欄だけが
 * 止まっている間は、止まっている欄を保存せず、ホストがまだ書いていないもの
 * （`HubDraft.changed`）を見て問う。[戻る] は、ホストが編集している所に
 * フォーカスを引き受ければ（`HubDraft.keep`）そこに、そうでなければ名前の欄に置く。
 *
 * [キャンセル] から出た問いの捨てる答えは [捨てる] と読む。ハブは閉じないためである。
 * フォームの欄の外（ソースの編集器）で、ホストが持つものを直したときも、問いを
 * 取り下げる（`edited`）。
 *
 * [キャンセル] と右のボタンは、ホストがまだ書いていないものを持つ間だけ出す。
 * フォームは、作るときに形を決めず、ホストが描き直させるたび（`showDraft`）に
 * ホストに聞き直して出し隠しする。欄の打ちかけ、フォーカス、タブ、出ている
 * 問いはそのまま残る。[キャンセル]（{@link cancel}）は、まだ書いていないものを
 * 捨てることを頼む。それがハブの全部であるとき（まだ書いていないタスク）と、
 * その書き込みの途中は、× と同じ閉じる手順を通る（`requestClose`）。途中に
 * 頼んだものは書き込みの終わりを待ち、書かずに終われば取り消される。そうで
 * なければ、閉じるときと同じく欄を保存し、失うものがあれば捨てるかを問うてから、
 * ハブを開いたまま捨てさせ、欄に打った値を全部捨てる。
 * 右のボタン（{@link write}）は、読めない打ちかけの欄があれば書かずにその欄へ
 * フォーカスを置く。次に、今の受け継ぐ値で日付の規則が破れた欄があれば、同じく
 * 書かずにその欄へフォーカスを置く。どちらも無ければ打ちかけの欄を保存してから
 * 書かせる。欄の Enter は欄を確定するだけで、書かない。
 *
 * ホストが行を移している間は、移動先で違いが出るキーごとに、その欄の行の下、
 * 欄の下の文の前に、「今の値」と「移動先」のどちらを選ぶかの行を出す
 * （`MoveRowsView`、`HubHost.moveRows`）。値を取り込み直すたびと、欄を止めるか
 * 開くたびに描き、欄の部品が行を組み直したら（`FieldGroupContext.rebuilt`）、
 * 欄の下の文と一緒に描き直す。選んだら、ホストに選択を渡す（`HubHost.chooseMove`）。
 * 同じ答えから、右のボタンの上の文の行に、全部のキーをまとめて選ぶ行と、移動先が
 * 足すタグの文を出す（`CreateLine.showMove`）。どちらで選んでも、同じ描き直しで両方が変わる。
 *
 * 欄の DOM 構築とコミット/echo の取り込みは欄の部品が持つ: 名前、状態、
 * 日付、タグ、スタイル、プロパティで、どれも `fields/` 配下にある。
 * 欄の部品は自前の task コピーを持たず、`FieldGroupContext.task`
 * 経由でホストの値を都度読み、値は `put` でホストに渡す。本体は欄の並び、
 * 誤りの出す場所、所見、閉じる手順を持つ。
 */
export class TaskHubForm implements HubForm {
    /**
     * Whether to throw away what a step would lose (values that cannot be
     * saved, what is held not written yet), asked before a close, and before
     * cancel throws away what is held with the hub left open.
     */
    private readonly guard: DraftGuard<'close' | 'discard'>;
    /** The user said to throw away what the close would lose: the close that goes on asks nothing more. */
    private thrownAway = false;
    /** The field whose change is being handed on to the host now; null between. */
    private handing: HubField | 'form' | null = null;
    /** Why the changes handed on were not taken, as said now, each of the field it came from. */
    private refusals: readonly FormIssue<HubField>[] = [];
    private actions!: FormActions;
    /** The line above the write, shown while the host holds something not written yet: where it goes, and why a write was refused. */
    private createLine!: CreateLine;
    private fieldCtx: FieldGroupContext;
    private readonly issues: IssueBoard<HubField>;
    /** What a move of the row says of each key under the key's field: its choice, or what happens (`HubHost.moveRows`). */
    private readonly moveRows: MoveRowsView;
    /** Where the form says what is of it as a whole: above its tabs, in sight from either. */
    private readonly formSays: HTMLElement;
    private tabs!: TabStrip<HubTab>;
    /** Where the task goes, the basic tab's first group; null on a hub that says no place. */
    private place: HubPlace | null = null;
    /** The row's own findings as last read (`hubFindings`), and the fields they lock. */
    private findings: readonly HubFinding[] = [];
    private locks: ReadonlySet<FindingField> = new Set();

    private nameField: NameField;
    private statusField: StatusField;
    private dateGroup: DateFieldGroup;
    private tagsField: TagsFieldGroup;
    private styleField: StyleFieldGroup;
    private propsField: PropertiesFieldGroup;

    constructor(
        private container: HTMLElement,
        private readonly host: HubHost,
        private deps: TaskHubFormDeps,
    ) {
        this.formSays = container.createDiv({ cls: 'tv-form__says tv-form__says--form' });
        this.issues = new IssueBoard<HubField>({
            field: (at) => this.slotOf(at),
            form: this.formSays,
        });
        this.moveRows = new MoveRowsView({
            under: (at) => this.slotOf(at)?.message ?? null,
            label: (row) => this.labelOf(row),
            choose: (key, choice) => this.host.chooseMove(key, choice),
        });
        this.guard = new DraftGuard<'close' | 'discard'>({
            loss: () => this.loss(),
            render: () => this.renderActions(),
            asked: () => this.actions.focusKeep(),
            goOn: (after) => {
                if (after === 'discard') {
                    // The hub stays open: the row no longer asks.
                    this.renderActions();
                    const draft = this.host.draft();
                    if (draft) this.throwAway(draft);
                    return;
                }
                this.discardUnsaved();
                this.thrownAway = true;
                this.deps.requestClose?.();
            },
        });
        this.fieldCtx = {
            task: () => this.host.task(),
            isShut: () => this.reach !== null,
            put: (updates, at) => this.handOn(updates, at),
            app: deps.app,
            plugin: deps.plugin,
            index: deps.index,
            // Read each time: the host offers none while it moves the row.
            get openSource() { return host.openSource; },
            issues: this.issues,
            rebuilt: () => {
                this.issues.redraw();
                this.moveRows.redraw();
            },
            moveProperties: () => {
                const shown = this.host.moveRows();
                if (!shown) return undefined;
                const kept = shown.rows.flatMap(row => (row.type === 'property' ? [{ folded: row.field, key: row.name }] : []));
                return { kept, order: shown.propertyOrder };
            },
            findings: () => this.findings,
            locked: (field) => this.locks.has(field),
        };
        this.readFindings();
        this.render();
        this.sayFindings();
        this.showMoveRows();
        host.bind(this);
    }

    // ==================== DOM 構築 ====================

    private render(): void {
        const c = this.container;
        c.addClass('tv-form'); // _form.css の行文法（ラベル列幅など）の適用ルート

        // What is of the form as a whole is said above the tabs (built
        // first, `formSays`); the fields, under them, in the two tabs.
        this.tabs = new TabStrip<HubTab>(c, [
            { id: 'basic', label: t('modal.hub.tabBasic'), icon: 'list' },
            { id: 'detail', label: t('modal.hub.tabDetail'), icon: 'sliders-horizontal' },
        ], { initial: tabOf(this.deps.opensOn ?? 'name') });
        const basic = this.tabs.pane('basic');
        const detail = this.tabs.pane('detail');
        basic.addClass('task-hub__pane--basic');
        detail.addClass('task-hub__pane--detail');

        // --- Where the task goes: the entry's, the basic tab's first group ---
        this.place = this.deps.place?.(basic) ?? null;

        // --- Name ---
        const nameGroup = basic.createDiv({ cls: 'tv-form__group' });
        this.nameField = new NameField(nameGroup, this.fieldCtx);

        // --- Status + Start / End / Due ---
        const scheduleGroup = basic.createDiv({ cls: 'tv-form__group' });
        this.statusField = new StatusField(scheduleGroup, this.fieldCtx);
        this.dateGroup = new DateFieldGroup(scheduleGroup, this.fieldCtx, {
            labels: { start: t('modal.start'), end: t('modal.end'), due: t('modal.due') },
            icons: { start: PROPERTY_ICONS.start, end: PROPERTY_ICONS.end, due: PROPERTY_ICONS.due },
        });

        // Each group of the details opens with its heading, in the group, so
        // the group's padding stands above the heading and not under it.
        // --- Built-in properties: Tags / Color / Linestyle / Mask ---
        const builtinGroup = detail.createDiv({ cls: 'tv-form__group' });
        builtinGroup.createEl('h4', { text: t('modal.hub.builtinProperties'), cls: 'tv-form__section-label' });
        this.tagsField = new TagsFieldGroup(builtinGroup, this.fieldCtx);
        this.styleField = new StyleFieldGroup(builtinGroup, this.fieldCtx);

        // --- Custom properties ---
        const propsGroup = detail.createDiv({ cls: 'tv-form__group' });
        propsGroup.createEl('h4', { text: t('modal.hub.customProperties'), cls: 'tv-form__section-label' });
        this.propsField = new PropertiesFieldGroup(propsGroup, this.fieldCtx);

        // The row of buttons, and the question a close puts in it, in the
        // foot, and the line of what the write does above it. Cancel, the
        // write and the line are offered while the host holds something not
        // written yet, as it says each time the row is drawn; the write reads
        // as it says then (`renderActions`).
        const createLine = new CreateLine(this.deps.foot, (choice) => this.host.chooseMove('all', choice), () => this.actions.focusAct());
        this.createLine = createLine;
        this.actions = new FormActions(this.deps.foot, {
            lead: (row: HTMLElement) => createLine.drawToggle(row),
            cancel: { run: () => this.cancel() },
            actions: [{ label: '', tone: 'cta', run: () => this.write() }],
            ask: {
                discardLabel: t('modal.hub.unsavedDiscard'),
                keepLabel: t('modal.hub.unsavedFix'),
                discard: () => this.guard.discard(),
                keep: () => this.fix(),
            },
        });
        // Typing in a field while asked is fixing it: the question is withdrawn.
        // In the place's fields too, which are of the draft as much.
        c.addEventListener('input', () => { this.guard.withdraw(); });
        this.renderActions();

        // The row's dates as it opens: their placeholders, and a rule the line
        // breaks (rule 4) said under the field it is of, as the editor's menu
        // says it — a row that breaks one is drawn in no view.
        this.dateGroup.refresh();
    }

    /** Where the field `at` says its issues now; null for a row that is not there. */
    private slotOf(at: HubField): IssueSlot | null {
        if (at === 'name') return this.nameField?.slot() ?? null;
        if (at === 'tags') return this.tagsField?.slot() ?? null;
        if (at === 'color' || at === 'linestyle' || at === 'mask') return this.styleField?.slot(at) ?? null;
        if (at === 'propKey' || at.startsWith('prop:')) return this.propsField?.slot(at) ?? null;
        return this.dateGroup?.slot(at as DateKey) ?? null;
    }

    /** The name of the field a move's row of a key stands under, as its choice is named. */
    private labelOf(row: Exclude<MoveRow, { type: 'tag' }>): string {
        switch (row.type) {
            case 'date': return row.key === 'due' ? t('modal.due') : this.dateGroup.labelOf(row.key);
            case 'style': return t(`modal.hub.${row.key}`);
            case 'property': return row.name;
        }
    }

    /**
     * Draw what a move says of each key under its field, and of the keys as
     * a whole above the write, from the one answer of the host: a choice
     * made in either is drawn in both. Their radio buttons take a choice as
     * the fields take an edit.
     */
    private showMoveRows(): void {
        const shown = this.host.moveRows();
        const enabled = this.reach === null;
        this.moveRows.show(shown, enabled);
        this.createLine.showMove(shown, enabled);
    }

    // ==================== 所見 ====================

    /** Read the row's findings and the fields they lock from the model. */
    private readFindings(): void {
        this.findings = hubFindings(this.host.task(), this.deps.plugin.settings.scopeKeys);
        this.locks = lockedFields(this.findings);
    }

    /**
     * Say each finding under the field it is of (the form's above its tabs),
     * with the line to open in the editor: the user fixes the block there.
     * With no row to open (`HubHost.openSource` null), nothing is offered.
     */
    private sayFindings(): void {
        const open = this.host.openSource;
        this.issues.set('findings', this.findings.map(finding => ({
            at: finding.field,
            tone: finding.tone,
            text: finding.text,
            ...(open && {
                action: {
                    label: t('modal.hub.openLine'),
                    run: () => {
                        const among = this.findings;
                        open(row => (row === this.host.task()
                            ? { line: finding.line }
                            : { line: lineOfFinding(finding, among, row, this.deps.plugin.settings.scopeKeys) }));
                    },
                },
            }),
        })));
    }

    // ==================== コミット ====================

    /** Hand `updates` on to the host from the field `at`: a refusal said meanwhile is of that field (`sayPut`). */
    private handOn(updates: Partial<Task> | null, at: HubField | 'form'): Written | Promise<Written> {
        const outer = this.handing;
        this.handing = at;
        try {
            return this.host.put(updates);
        } finally {
            this.handing = outer;
        }
    }

    // ==================== 閉じる手順 ====================

    /**
     * Whether the hub may close now (the panel asks it after the source mode):
     * every field typed in and not committed is saved, as a blur would, with no
     * blur waited for. A value that cannot be saved keeps the hub open and asks
     * whether to throw it away (`'stay'`); on a task not written yet, so does
     * anything it was given, and what is asked about is the whole task. Saved, the host
     * answers (`HubHost.closing`). While the whole form is shut nothing is
     * saved and nothing asked: the host answers at once (a create under way
     * is waited for). While only the fields are, they are not
     * saved, and what the host holds is asked of.
     */
    beforeClose(): CloseAnswer {
        const goes = this.reach === 'form' || this.saveForClose();
        // What the user said to throw away is thrown away for the close it was said for, and no later one.
        this.thrownAway = false;
        return goes ? this.host.closing() : 'stay';
    }

    /**
     * Save every field for a close, as a blur would: whether it goes on. Not
     * when a value cannot be saved, nor when, saved, a task not written yet
     * holds what was given (all that was typed is in it only now): the
     * question is put then.
     */
    private saveForClose(): boolean {
        return this.saveFor('close');
    }

    /** Save every field for the step `after`, as a blur would: whether it goes on, the question put where it would lose anything. */
    private saveFor(after: 'close' | 'discard'): boolean {
        if (!this.guard.request(after)) return false;
        this.saveTyped();
        return this.guard.request(after);
    }

    // ==================== まだ書いていないもの ====================

    /**
     * Write what the host holds not written yet, as the fields hold it: a
     * value typed that does not read, and then a date the rules across the
     * dates do not let be written as it is inherited now, keeps it from
     * being written, and takes the focus (why is said under it); what is
     * typed and reads is put in first, as a close saves it. A question a
     * close put is withdrawn: writing is acting on what it was about. While
     * the fields are shut they are neither seen nor put in:
     * the host's write is asked as it holds them.
     */
    write(): void {
        const draft = this.host.draft();
        if (!draft?.canWrite()) return;
        this.guard.withdraw();
        const broken = this.reach === null ? this.dateGroup.ruleBroken()[0] : undefined;
        const first = this.unsaved()[0]?.input ?? (broken && this.dateGroup.getInput(broken));
        if (first) {
            this.focusTo({ to: first });
            return;
        }
        this.saveTyped();
        draft.write();
    }

    /**
     * Put in what is typed in every field, as a close saves it, with no
     * question (`HubForm.putTyped`): a value that cannot be saved keeps all
     * of it, and takes the focus. A question a close put is withdrawn once
     * all is put in: nothing it asked of is left. While the fields
     * are shut nothing is put in from them, and all is.
     */
    putTyped(): boolean {
        const first = this.unsaved()[0];
        if (first) {
            this.focusTo({ to: first.input });
            return false;
        }
        this.saveTyped();
        this.guard.withdraw();
        return true;
    }

    /**
     * Save what is typed in every field as a blur would, with no question
     * and nothing stopped (`HubForm.saveTyped`): a value that cannot be saved
     * stays typed, as a blur leaves it. While the fields
     * are shut nothing is saved from them.
     */
    saveTyped(): void {
        for (const part of this.parts()) part.save();
    }

    /**
     * Cancel: throw away what the host holds not written yet. Where that is
     * all the hub is (`HubDraft.discard` null), and while its write is under
     * way, it is the close the user asks for, as ×: one asked during the
     * write waits for it, and is withdrawn once it ends unwritten, what is
     * held kept. Otherwise the fields are saved as for a close, and what
     * would be lost asked about (the answer that throws it away goes on to
     * throw it away); then the host throws it away with the hub left open
     * ({@link throwAway}). While only the fields are shut, they
     * are not saved, and what the host holds is asked of.
     */
    private cancel(): void {
        const draft = this.host.draft();
        if (!draft) return;
        if (!draft.discard || draft.writing()) {
            this.deps.requestClose?.();
            return;
        }
        if (this.saveFor('discard')) this.throwAway(draft);
    }

    /**
     * Have the host throw away what it holds (`HubDraft.discard`), and
     * throw away all that is typed in the fields, those shut among them:
     * what was typed was of what is thrown away, and the fields show the
     * host's value as it is now.
     */
    private throwAway(draft: HubDraft): void {
        draft.discard?.();
        for (const part of this.fields()) part.discardTyped();
    }

    /**
     * A write ended unwritten (`HubForm.notWritten`): the focus goes where
     * what keeps it from being written is, unless it is in the hub already,
     * where the user goes on. With a write that may be asked again nothing
     * is to be fixed: the write takes it. Without, it is the place:
     * the field of the place's group it answers, its tab chosen first, and
     * with no field there, the basic tab's button, the place shown in its
     * tab. A button raises no on-screen keyboard; a field does.
     */
    notWritten(): void {
        const draft = this.host.draft();
        if (!draft || this.deps.hasFocus?.()) return;
        if (draft.canWrite()) {
            this.actions.focusAct();
            return;
        }
        const field = this.placeFocusOf();
        if (field) this.focusTo(field);
        else this.tabs.focusTab('basic');
    }

    /**
     * The parts of the form a close asks: the name, the dates, the style,
     * the tags and the properties. None while they are shut: a field that
     * takes no edit is neither saved nor asked of.
     */
    private parts(): ClosingPart[] {
        return this.reach !== null ? [] : this.fields();
    }

    /** The parts of the form, shut or not. */
    private fields(): ClosingPart[] {
        const dates: ClosingPart = {
            unsaved: () => this.dateGroup.unsaved().map(key => ({ label: this.dateGroup.labelOf(key), input: this.dateGroup.getInput(key) })),
            discardUnsaved: () => this.dateGroup.discardUnsaved(),
            discardTyped: () => this.dateGroup.discardTyped(),
            save: () => this.dateGroup.save(),
        };
        return [this.nameField, dates, this.styleField, this.tagsField, this.propsField];
    }

    private unsaved(): UnsavedField[] {
        return this.parts().flatMap(part => part.unsaved());
    }

    /**
     * What a close, or cancel, would lose. While the host writes each change
     * as it comes, the values that cannot be saved, by their fields' names:
     * the rest is written as it is saved. While it holds something not
     * written yet, the whole of it, once it was given anything: a value typed
     * that cannot be saved, or a change saved (`HubDraft.changed`). A change
     * it refused is not among them: its field shows what is held. Nothing
     * while the whole form is shut, nor once the user said to throw it away.
     */
    private loss(): Loss | null {
        if (this.reach === 'form' || this.thrownAway) return null;
        const fields = this.unsaved();
        const draft = this.host.draft();
        if (draft) return fields.length > 0 || draft.changed() ? { kind: 'draft' } : null;
        return fields.length > 0 ? { kind: 'unsaved', fields: fields.map(one => one.label) } : null;
    }

    /** Throw away what cannot be saved, as the close said to: those fields show their values again. */
    private discardUnsaved(): void {
        for (const part of this.parts()) part.discardUnsaved();
    }

    /**
     * Keep, as asked: the question is withdrawn, and the first field that
     * cannot be saved takes the focus; with none (what is held kept), where
     * the host takes it (`HubDraft.keep`), else the name, the first of the
     * fields.
     */
    private fix(): void {
        const first = this.unsaved()[0];
        this.guard.keep();
        if (!first && this.host.draft()?.keep?.()) return;
        const to = first?.input ?? this.nameField.fieldElement();
        if (to) this.focusTo({ to });
    }

    /**
     * The buttons in the overlay's foot: the question a close puts, its answer
     * that keeps reading as what it keeps (the value to fix, the task to
     * go on with), and, as the host answers now, cancel, the write and the
     * line above them while it holds something not written yet.
     */
    private renderActions(): void {
        const loss = this.guard.asking;
        const draft = this.host.draft();
        const ask = loss?.kind === 'unsaved'
            ? t('modal.hub.unsavedAsk', { fields: loss.fields.join(t('modal.hub.fieldJoin')) })
            : loss?.kind === 'draft' ? draft?.discardAsk ?? null : null;
        this.createLine.offer(draft?.label ?? null);
        this.actions.render({
            busy: draft?.writing() ?? false,
            ctaEnabled: draft?.canWrite() ?? false,
            ask,
            ...(loss?.kind === 'draft' && { keep: t('modal.draft.keep') }),
            // Cancel throws away what is held with the hub left open: its answer does not close.
            ...(this.guard.step === 'discard' && { discard: t('modal.draft.discard') }),
            offered: draft !== null,
            ...(draft && { act: { label: draft.label, busyLabel: draft.busyLabel } }),
        });
    }

    // ==================== 外部変更の取り込み ====================

    /**
     * ホストの値をフォームへ反映する（自書き込みの echo / 外部編集 / 拒否の後の写し）。
     * focus 中・IME composition 中のフィールドはスキップ。
     */
    refresh(): void {
        this.readFindings();
        this.nameField.refresh();
        this.statusField.refresh();
        this.dateGroup.refresh();
        this.styleField.refresh();
        this.tagsField.refresh();
        this.propsField.refresh();
        this.place?.refresh();
        this.sayFindings();
        this.showMoveRows();
    }

    /**
     * Said while a field hands its change on, a refusal is of that field, and
     * said under it beside the others said since the last was taken back:
     * each field refused says why. Said after, it is a write's answer, said
     * above the tabs in place of what was said.
     */
    sayPut(refusal: string | null): void {
        if (refusal === null) this.refusals = [];
        else {
            const said: FormIssue<HubField> = { at: this.handing ?? 'form', tone: 'error', text: refusal };
            this.refusals = this.handing === null ? [said] : [...this.refusals, said];
        }
        this.issues.set('put', this.refusals);
    }

    sayWrite(refusal: string | null): void {
        this.createLine.say('write', refusal === null ? [] : [{ at: 'form', tone: 'error', text: refusal }]);
    }

    sayPlace(issues: readonly FormIssue<never>[]): void {
        this.createLine.say('place', issues);
    }

    sayFilter(issues: readonly FormIssue<never>[]): void {
        this.createLine.say('filter', issues);
    }

    /**
     * Meet a condition as `fix` says, through the fields as a user would
     * (`HubForm.meet`): one value written by its field's own write, the same
     * a pick or a menu of the field makes; of more, a menu under `anchor`
     * to choose one from, the statuses drawn as the status field's menu
     * draws them; a field a value is typed in focused, its tab chosen first.
     */
    meet(fix: UnmetFix, anchor: HTMLElement): void {
        if (this.reach !== null) return;
        switch (fix.kind) {
            case 'none':
                return;
            case 'focus':
                this.focusField(fix.field === 'note' ? 'place' : fix.field);
                return;
            case 'write': {
                const [one, ...more] = fix.writes;
                if (more.length === 0) {
                    this.writeFix(one);
                    return;
                }
                this.deps.plugin.menuPresenter.present(
                    (menu) => this.fixItems(menu, fix.writes),
                    { kind: 'belowRect', rect: anchor.getBoundingClientRect() },
                );
            }
        }
    }

    /** The items of a menu choosing one of `writes`, each written as it is picked. */
    private fixItems(menu: Menu, writes: readonly FixWrite[]): void {
        const defs = this.deps.plugin.settings.statusDefinitions;
        const statuses = writes.flatMap(w => (w.field === 'status' ? [w.value] : []));
        addStatusItems(menu, defs.filter(def => statuses.includes(def.char)), this.host.task().statusChar, (char) => this.statusField.write(char));
        for (const w of writes) {
            if (w.field === 'status' && defs.some(def => def.char === w.value)) continue;
            menu.addItem(item => item.setTitle(fixTitle(w, defs)).onClick(() => this.writeFix(w)));
        }
    }

    /** Write `w` by its field, as a user's change of it. */
    private writeFix(w: FixWrite): void {
        switch (w.field) {
            case 'status': this.statusField.write(w.value); return;
            case 'color': case 'linestyle': this.styleField.write(w.field, w.to); return;
            case 'tags': this.tagsField.write(w.add, w.remove); return;
            case 'start': case 'end': case 'due': this.dateGroup.write(w.field, w.to); return;
            case 'property': this.propsField.write(w.key, w.to); return;
            case 'note': this.place?.nameNote?.(w.path); return;
        }
    }

    showDraft(): void {
        this.renderActions();
    }

    edited(): void {
        this.guard.withdraw();
    }

    /** How far the form takes no edit now, as the host answers (`HubHost.shut`); null while it takes them all. */
    private get reach(): HubShut['reach'] | null {
        return this.host.shut()?.reach ?? null;
    }

    /**
     * The fields enabled or not, and the notice of why not, as the host says.
     * Wholly shut, the form loses nothing to a close (`loss`), so a question
     * a close put is withdrawn: it would ask of fields that take no answer,
     * beside the row of what shut them. With only the fields shut, a
     * question of values that cannot be saved is withdrawn as well, and one
     * of what the host holds stays: it is still to be answered. The values
     * typed stay, and a close once the fields open again asks of them anew.
     */
    showShut(): void {
        const shut = this.host.shut();
        this.setEnabled(shut?.reach ?? null);
        this.showMoveRows();
        this.issues.set('shut', shut && shut.why !== null ? [{ at: 'form', tone: 'warning', text: shut.why }] : []);
        if (shut && (shut.reach === 'form' || this.guard.asking?.kind === 'unsaved')) this.guard.withdraw();
    }

    /** Each field enabled unless `reach` shuts it: either reach shuts every field, the place's among them. */
    private setEnabled(reach: HubShut['reach'] | null): void {
        const enabled = reach === null;
        this.place?.setEnabled(enabled);
        this.nameField?.setEnabled(enabled);
        this.statusField?.setEnabled(enabled);
        this.dateGroup?.setEnabled(enabled);
        this.styleField?.setEnabled(enabled);
        // tags / props の動的セクションは shut を見て再構築する
        this.tagsField?.setEnabled(enabled);
        this.propsField?.setEnabled(enabled);
    }

    // ==================== focus ====================

    /**
     * Focus the field named, its text met as its kind asks (a property of
     * the hub's menu): once the menu the item was chosen in has gone
     * (`placeFocus`), as a menu shown as a sheet slides away after the item.
     */
    focusField(field: TaskHubFocusField): void {
        const to = this.focusOf(field);
        if (to) this.focusTo(to);
    }

    focusPlace(): void {
        this.focusField('place');
    }

    /**
     * Put the focus on a field of the form, its tab chosen first: a field in
     * a tab not chosen takes no focus. The browser scrolls the body for it
     * as it takes the focus.
     */
    private focusTo(focus: FieldFocus<HTMLElement>): void {
        this.tabs.reveal(focus.to);
        placeFocus(focus);
    }

    /**
     * Where the focus goes for the field named, and how its text is met
     * there (`selectionOnFocus`; the place's first field as its group says):
     * what the hub opens on (`initialFocus`) and what the menu focuses
     * alike. Null when the form has no such field.
     */
    focusOf(field: TaskHubFocusField): FieldFocus<HTMLElement> | null {
        if (field === 'place') return this.placeFocusOf();
        const to = this.fieldElement(field);
        return to ? { to, selection: selectionOnFocus(field) } : null;
    }

    private placeFocusOf(): FieldFocus<HTMLElement> | null {
        return this.place?.focus() ?? null;
    }

    /** The element of the field named. */
    fieldElement(field: TaskHubFocusField): HTMLElement | null {
        if (field === 'place') return this.placeFocusOf()?.to ?? null;
        if (field.startsWith('property:')) {
            return this.propsField.fieldElement(field.slice('property:'.length));
        }
        switch (field) {
            case 'name': return this.nameField.fieldElement();
            case 'status': return this.statusField.fieldElement();
            case 'start': return this.dateGroup?.getInput('startDate');
            case 'end': return this.dateGroup?.getInput('endDate');
            case 'due': return this.dateGroup?.getInput('dueDate');
            case 'tags': return this.tagsField.fieldElement();
            case 'color': return this.styleField?.getInput('color') ?? null;
            case 'linestyle': return this.styleField?.getInput('linestyle') ?? null;
            case 'mask': return this.styleField?.getInput('mask') ?? null;
            case 'properties': return this.propsField.fieldElement();
            default: return null;
        }
    }

    /** The hub closed: what it built of the place takes nothing more. */
    dispose(): void {
        this.place?.dispose();
        this.place = null;
        this.moveRows.dispose();
    }
}

/** What an item choosing `w` reads: the value written, as its field shows it. */
function fixTitle(w: FixWrite, defs: readonly StatusDefinition[]): string {
    switch (w.field) {
        case 'status': return getStatusLabel(w.value, [...defs]);
        case 'note': return w.path;
        case 'tags': return w.add.map(tag => `#${tag}`).join(' ');
        case 'property': return w.to.kind === 'value' ? PropertyValues.display(w.to.value) : '';
        case 'start': case 'end': case 'due': return w.to.kind === 'value' ? [w.to.value.date, w.to.value.time ?? ''].join(' ').trim() : '';
        case 'color': case 'linestyle': return w.to.kind === 'value' ? w.to.value : '';
    }
}
