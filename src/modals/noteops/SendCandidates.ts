import { t } from '../../i18n';
import { createFormRow } from '../form/formRow';
import type { CandidateView, SendViewState } from './SendDialog';

/**
 * The values a send offers to write into the note, as a form shows them
 * after the destination's group: under a section label for each place they
 * are written in (the frontmatter's keys, then the lines above the first
 * heading), each a form row with its box. It draws what the send's logic
 * says of them (`SendViewState.candidates`) and holds nothing of a send.
 * The hub moving a row holds it, after the place's fields (`RowPlace`).
 *
 * A section is out of the form while it offers none, put in and taken out
 * rather than hidden: the last group in the form draws no divider under it
 * (`_form.css`), and a hidden group would still be one.
 */
export class SendCandidates {
    /** A section for each place the values are written in, in the order the note holds them. */
    private readonly groups: { to: CandidateView['to']; label: HTMLElement; el: HTMLElement }[] = [];

    /**
     * Build its sections, out of the form until they are drawn; they go
     * after `after`, the destination's group, in `parent`.
     */
    constructor(parent: HTMLElement, private readonly after: HTMLElement, private readonly onCheck: (key: string, checked: boolean) => void) {
        for (const [to, text] of [['frontmatter', t('modal.send.frontmatter')], ['root', t('modal.send.root')]] as const) {
            const label = parent.createEl('h4', { cls: 'tv-form__section-label', text });
            const el = parent.createDiv({ cls: `tv-form__group tv-send__candidates tv-send__candidates--${to}` });
            label.detach();
            el.detach();
            this.groups.push({ to, label, el });
        }
    }

    /** Draw the values offered as the send's state says. */
    render(candidates: SendViewState['candidates']): void {
        let after = this.after;
        for (const group of this.groups) {
            group.el.empty();
            group.label.detach();
            group.el.detach();
            const ones = candidates?.filter(one => one.to === group.to) ?? [];
            if (ones.length === 0) continue;
            after.after(group.label, group.el);
            after = group.el;
            for (const one of ones) this.renderCandidate(group.el, one);
        }
    }

    /** Take what it put in the form out of it. */
    remove(): void {
        for (const group of this.groups) {
            group.label.detach();
            group.el.detach();
        }
    }

    /**
     * A value offered to write into the note, a form row, as the hub's
     * properties are: the key in the label's place, and the box, the value
     * and where it comes from in the control's.
     */
    private renderCandidate(groupEl: HTMLElement, one: CandidateView): void {
        const { row } = createFormRow(groupEl, one.key, { alignStart: true });
        const label = row.createEl('label', { cls: 'tv-send__candidate' });
        const box = label.createEl('input', { type: 'checkbox' });
        box.checked = one.checked;
        box.disabled = one.shut !== null;
        box.addEventListener('change', () => this.onCheck(one.key, box.checked));
        label.createSpan({ cls: 'tv-send__value', text: one.value });
        label.createSpan({ cls: 'tv-send__from', text: one.from });
        if (one.shut) label.createSpan({ cls: 'tv-send__from', text: one.shut });
    }
}
