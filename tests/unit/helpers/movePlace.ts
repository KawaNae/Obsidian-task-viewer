import { PlaceFields, type VaultChanges } from '../../../src/modals/place/PlaceFields';
import type { MoveView, RowMove } from '../../../src/modals/hub/RowMove';
import type { SendViewState } from '../../../src/modals/noteops/SendDialog';
import type { DestinationAsk } from '../../../src/services/data/NotePlaces';

/** Changes of a vault that tells of none. */
export const NO_CHANGES: VaultChanges = { on: () => () => { } };

/**
 * The fields of where a moved row goes, as the hub's place holds them while
 * the move lasts (`RowPlace`), apart from the DOM: the place fields
 * (`PlaceFields`) open on where the move opens them and tell the move what
 * they name, and the view records what the move draws. The test types in
 * them by {@link change}.
 */
export class MovePlace implements MoveView {
    readonly drawn: SendViewState[] = [];
    private readonly fields: PlaceFields;

    /** @param changes what tells the fields of the vault's changes; none, nothing does */
    constructor(readonly move: RowMove, changes: VaultChanges = NO_CHANGES) {
        this.fields = new PlaceFields(move.initial, move, null, changes);
        move.show(this);
    }

    /** The fields hold `ask` now, as typed in. */
    change(ask: DestinationAsk): void {
        this.fields.fieldsChanged(ask);
    }

    render(state: SendViewState): void {
        this.drawn.push(state);
    }

    readAgain(): void {
        this.fields.readAgain();
    }

    /** The move's fields give way: an answer that comes after tells it nothing. */
    leave(): void {
        this.fields.dispose();
        this.move.show(null);
    }
}

/**
 * The place of a hub on a row as its form refreshes it (`RowPlace.refresh`):
 * the fields of the move the host is in, built as it comes to be in one and
 * let go as it leaves it.
 */
export function movePlaceOf(host: { moving(): RowMove | null }) {
    let place: MovePlace | null = null;
    return {
        refresh(): void {
            const move = host.moving();
            if (move === (place?.move ?? null)) return;
            place?.leave();
            place = move ? new MovePlace(move) : null;
        },
        /** The fields of the move the host is in as last refreshed. */
        fields(): MovePlace {
            if (!place) throw new Error('the host is in no move');
            return place;
        },
    };
}
