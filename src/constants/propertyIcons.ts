import type { PropertyType } from '../types';

export const PROPERTY_ICONS: Record<string, string> = {
    status: 'circle-check',
    start: 'play',
    end: 'square',
    due: 'flag',
    tags: 'tags',
    color: 'palette',
    linestyle: 'pen-line',
    mask: 'eye-off',
};

/**
 * The icon of a custom property's value by its type: the card's menu marks
 * a property with it, the hub its key's label and the type's line of its
 * menu. No value is marked as a text is.
 */
export const PROPERTY_TYPE_ICONS: Readonly<Record<PropertyType, string>> = {
    text: 'type',
    number: 'hash',
    boolean: 'toggle-left',
    list: 'list',
    null: 'type',
};
