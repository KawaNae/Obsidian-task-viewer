import type { CreatePlaces, PlaceInNote } from '../../../src/services/data/CreatePlaces';
import type { NotePlaces, PlaceFound } from '../../../src/services/data/NotePlaces';

/**
 * What a place in a note is, read as the hub on a task not written yet
 * opened on it reads it (`TaskHubPanel.draftHostOf`): its note as the place
 * fields name it as they open (`CreatePlaces.askOf`), at the place's own
 * spot, a new note's folder reckoned from no note, and a note not there read
 * as the lines the place makes it of (`CreatePlaces.seedAt`). It throws
 * where the place names no one note.
 */
export async function readPlaceIn(places: CreatePlaces, notePlaces: NotePlaces, place: PlaceInNote): Promise<PlaceFound> {
    const read = await notePlaces.readPlaceAt({ note: places.askOf(place).note, spot: place.spot }, '', path => places.seedAt(path, place));
    if (read.kind === 'unnamed' || read.kind === 'ambiguous') throw new Error(`the place names no one note: ${read.kind}`);
    return read;
}
