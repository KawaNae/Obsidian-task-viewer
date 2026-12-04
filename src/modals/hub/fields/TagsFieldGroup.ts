import { setIcon } from 'obsidian';
import { t } from '../../../i18n';
import { getEffectiveTags } from '../../../services/data/EffectiveProperties';
import { TagExtractor } from '../../../services/parsing/utils/TagExtractor';
import { FilterValueCollector } from '../../../services/filter/FilterValueCollector';
import { CascadeSource } from '../CascadeSource';
import { TaskUpdateBuilder } from '../../form/TaskUpdateBuilder';
import { createFormRow } from '../../form/formRow';
import { bindField, onWritten, type BoundField, type Written } from '../../form/bindField';
import { readIssue, type IssueSlot } from '../../form/FormIssue';
import { TagInput } from '../../../services/parsing/utils/TagInput';
import { TagRule } from '../../../services/parsing/utils/TagRule';
import { optional } from '../../../utils/values/Read';
import { PROPERTY_ICONS } from '../../../constants/propertyIcons';
import { ValueSuggest } from '../../../suggest/ValueSuggest';
import { pressKey } from '../../../views/sharedUI/PressCommit';
import { FieldMenuButton, copyItems } from '../../form/FieldMenuButton';
import type { ClosingPart, FieldGroupContext, UnsavedField } from './FieldGroupContext';

const ADD_TAGS = optional(TagInput);

/**
 * タグ chips + 追加 input。effective 表示のうち:
 * - content 由来 #tag → ロック chip（編集は name フィールドの責務）
 * - own property 宣言 → ×付き chip（削除可）
 * - cascade 由来のみ → グレーロック chip + 出所（負の上書きは提供しない）
 *
 * 追加の欄は `TagInput` で読み（空白で区切った語、`#` は有っても無くても
 * よい）、1つのタグに読めない語は欄の下に理由を出して足さない。chip の増減で
 * 組み直しても、打ちかけの字は残す。足す書き込みが拒まれたら、打った字を欄に戻す。
 *
 * 追加の欄の右端の … は、chip に見えているタグ（継承したタグと名前のタグも）を
 * `#a #b` の形でコピーする。追加の欄に打った字は、まだタグでないので含めない。
 */
export class TagsFieldGroup implements ClosingPart {
    private sectionEl: HTMLElement;
    private addInput: HTMLInputElement | null = null;
    private addWrap: HTMLElement | null = null;
    private says: HTMLElement | null = null;
    private addBound: BoundField<string[] | undefined> | null = null;
    /** The list under the add field as last built: closed before the rows are built anew. */
    private suggest: ValueSuggest | null = null;
    /** What is typed in the add field and not yet added: kept across a rebuild. */
    private draft = '';

    constructor(container: HTMLElement, private ctx: FieldGroupContext) {
        this.sectionEl = container.createDiv({ cls: 'task-hub__tags' });
        this.render(true);
    }

    render(force = false): void {
        if (!force && this.sectionEl.contains(this.sectionEl.ownerDocument.activeElement)) return;
        this.suggest?.close();
        this.sectionEl.empty();

        const task = this.ctx.task();
        // A finding in the tags' block locks them as the form's shut does.
        const shut = this.ctx.isShut() || this.ctx.locked('tags');
        const contentTags = new Set(TagExtractor.fromContent(task.content ?? ''));
        const ownTags = new Set(task.tags);

        // pills（フル幅、行の外）
        const effectiveTags = getEffectiveTags(task);
        if (effectiveTags.length > 0) {
            const chipsEl = this.sectionEl.createDiv({ cls: 'tv-ctrl__pills task-hub__tag-pills' });
            for (const tag of effectiveTags) {
                const chip = chipsEl.createSpan({ cls: 'tv-ctrl__pill task-hub__tag-chip' });
                chip.createSpan({ text: `#${tag}` });
                if (contentTags.has(tag)) {
                    chip.addClass('task-hub__tag-chip--locked');
                    chip.setAttribute('aria-label', t('modal.hub.contentTagLocked'));
                } else if (ownTags.has(tag)) {
                    const removeBtn = chip.createEl('button', { cls: 'tv-icon-btn tv-ctrl__pill-remove' });
                    setIcon(removeBtn.createSpan(), 'x');
                    removeBtn.setAttribute('aria-label', t('modal.hub.removeTag', { tag }));
                    removeBtn.disabled = shut;
                    pressKey(removeBtn, `tags:${tag}:remove`);
                    removeBtn.addEventListener('click', () => this.commit(task.tags.filter(x => x !== tag)));
                } else {
                    const source = CascadeSource.forTag(task, tag);
                    chip.addClass('task-hub__tag-chip--locked');
                    chip.addClass('task-hub__tag-chip--cascade');
                    chip.setAttribute('aria-label', t('modal.hub.cascadeTagLocked', { source: CascadeSource.label(source) }));
                    // The chip opens the line that adds the tag, when there is a row to open.
                    const open = this.ctx.openSource;
                    if (open) {
                        // Pressed as a button is: it opens the line.
                        chip.setAttribute('role', 'button');
                        pressKey(chip, `tags:${tag}:source`);
                        chip.addEventListener('click', () => open(row => CascadeSource.lineOfTag(row, tag)));
                    }
                }
            }
        }

        // label + input の行（中央揃え — 他フィールドと同じ）
        const { row, says } = createFormRow(this.sectionEl, t('modal.hub.tags'), { icon: PROPERTY_ICONS.tags });
        this.says = says;
        const inputWrap = row.createDiv({ cls: 'tv-ctrl__input-wrap tv-ctrl__input-wrap--glow task-hub__tag-add-wrap tv-form__control' });
        this.addWrap = inputWrap;
        const input = inputWrap.createEl('input', {
            type: 'text',
            placeholder: t('modal.hub.addTag'),
            cls: 'tv-ctrl__input',
        });
        this.addInput = input;
        input.disabled = shut;
        input.value = this.draft;
        // Its only item copies the tags the chips show, the inherited ones
        // and the name's among them; none while there are none.
        new FieldMenuButton(inputWrap, {
            label: t('modal.hub.fieldMenu', { field: t('modal.hub.tags') }),
            key: 'tags:menu',
            fields: () => [input],
            menu: () => ({ heads: [], items: copyItems(getEffectiveTags(this.ctx.task()).map(tag => `#${tag}`).join(' ')) }),
            presenter: this.ctx.plugin.menuPresenter,
            disabled: () => shut,
        });
        input.addEventListener('input', () => { this.draft = input.value; });

        const addTags = (added: readonly string[]): void => {
            const typed = input.value;
            this.draft = '';
            input.value = '';
            const write = this.commit([...this.ctx.task().tags, ...added]);
            // Refused where it may be taken once added again: what was typed is
            // the field's again, unless something was typed since. Dropped, the
            // field stays empty, as the value it stands for is.
            if (write !== undefined) onWritten(write, (written) => {
                if (written !== false || this.draft !== '') return;
                this.draft = typed;
                if (this.addInput && this.addInput.value === '') this.addInput.value = typed;
            });
        };

        this.suggest = new ValueSuggest(this.ctx.app, input, {
            candidates: (query) => {
                const q = query.trim().toLowerCase().replace(/^#/, '');
                const selected = new Set(getEffectiveTags(this.ctx.task()).map(TagRule.key));
                return FilterValueCollector.collectTags(this.ctx.index.getTasks())
                    .filter(v => !selected.has(TagRule.key(v)))
                    .filter(v => !q || v.toLowerCase().includes(q));
            },
            render: (val, el) => el.setText(`#${val}`),
            pick: (val) => addTags([val]),
        });
        // The field stands for nothing: what it reads is added, and it empties.
        this.addBound = bindField(input, {
            codec: ADD_TAGS,
            current: () => undefined,
            commit: (added) => { if (added) addTags(added); },
            issues: (issue) => this.ctx.issues.set('tags', readIssue('tags', issue)),
            takesEnter: () => this.suggest?.listShown ?? false,
        });
        input.addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key === 'Backspace' && !input.value) {
                // 空入力での Backspace は末尾の削除可能タグ（own 宣言かつ
                // content 由来でない）を除去する — filter pill と同じ操作感
                const current = this.ctx.task();
                const removable = current.tags.filter(x => !contentTags.has(x));
                const last = removable[removable.length - 1];
                if (last) this.commit(current.tags.filter(x => x !== last));
            }
        });
        this.ctx.rebuilt();
    }

    /**
     * Add `add` to the task's own tags and take `remove` out of them, as the
     * add field and a chip's × do, the chips drawn at once. A tag of the
     * name is the name's: taking it out here leaves it there.
     */
    write(add: readonly string[], remove: readonly string[]): void {
        const out = new Set(remove.map(TagRule.key));
        void this.commit([...this.ctx.task().tags.filter(tag => !out.has(TagRule.key(tag))), ...add]);
    }

    private commit(tags: string[]): Written | Promise<Written> | undefined {
        if (this.ctx.isShut() || this.ctx.locked('tags')) return undefined;
        const write = this.ctx.put(TaskUpdateBuilder.tags(this.ctx.task(), tags), 'tags');
        // 構造コミット（chip の増減）は楽観 model から即時再描画する。
        // echo 待ちだと focus がセクション内にある間 chip が現れ/消えない。
        const restoreFocus = !!this.addInput && this.addInput.ownerDocument.activeElement === this.addInput;
        this.render(true);
        if (restoreFocus) this.addInput?.focus();
        return write;
    }

    unsaved(): UnsavedField[] {
        return this.addBound?.pending()?.ok === false && this.addInput
            ? [{ label: t('modal.hub.tags'), input: this.addInput }]
            : [];
    }

    discardUnsaved(): void {
        if (this.addBound?.pending()?.ok !== false) return;
        this.draft = '';
        this.addBound.discard();
    }

    discardTyped(): void {
        this.draft = '';
        this.addBound?.discard();
    }

    save(): void {
        if (this.addBound?.pending()?.ok) this.addBound.commit();
    }

    /** 外部変更（echo）の取り込み。focus 中はスキップする既存の render ガードに乗る。 */
    refresh(): void {
        this.render();
    }

    setEnabled(_enabled: boolean): void {
        // shut は ctx.isShut() 経由で反映されるため、
        // disabled の見た目更新は force rebuild だけで足りる。
        this.render(true);
    }

    /** Where the add field says its issues: its box and the line under its row. */
    slot(): IssueSlot | null {
        return this.addWrap && this.says ? { input: this.addWrap, message: this.says } : null;
    }

    /** The field that adds a tag. */
    fieldElement(): HTMLElement | null {
        return this.addInput ?? null;
    }
}
