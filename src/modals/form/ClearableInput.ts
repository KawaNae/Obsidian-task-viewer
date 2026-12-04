import { ClearButton } from './ClearButton';

/**
 * What stands at the end of a text field that writes nothing of its own and
 * empties it: a {@link ClearButton}, or the hub's … (`FieldMenuButton`),
 * whose menu empties it by Clear value among its items. It follows what is
 * typed in the field; a value put in by script, and the field's being
 * disabled, once the owner calls {@link sync}.
 */
export interface FieldEnd {
    sync(): void;
}

/**
 * Empty `input` as deleting its text does: the value '' and an `input`
 * event, which whoever listens to the field (its owner, its list of
 * candidates) meets as it meets the user's typing.
 */
export function emptyField(input: HTMLInputElement): void {
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A × that empties the field ({@link emptyField}), the focus kept in it to type on. */
function clearEnd(box: HTMLElement, input: HTMLInputElement): FieldEnd {
    return new ClearButton(box, input, { clear: () => emptyField(input), focusesField: true });
}

/**
 * A text field in a form row (`createFormRow`) that can be emptied, in its
 * box with what empties it at its end (`end`): a × ({@link ClearButton})
 * where none is given. The note and the heading fields of the section
 * dialog have the ×; those of the hub's place, a … (`DestinationField`).
 */
export function createClearableInput(
    row: HTMLElement,
    placeholder: string,
    end: (box: HTMLElement, input: HTMLInputElement) => FieldEnd = clearEnd,
): { input: HTMLInputElement; end: FieldEnd } {
    const box = row.createDiv({ cls: 'tv-form__control' });
    const input = box.createEl('input', {
        type: 'text',
        cls: 'tv-ctrl__text-input tv-ctrl__text-input--md tv-ctrl__text-input--glow',
        placeholder,
    });
    return { input, end: end(box, input) };
}
