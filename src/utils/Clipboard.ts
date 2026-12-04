import { Notice } from 'obsidian';

/** What a notice says once a text is put on the clipboard, and once the clipboard refuses it. */
export interface CopySays {
    readonly copied: string;
    readonly failed: string;
}

/** Put `text` on the clipboard, and say in a notice that it is there, or that the clipboard refused it. */
export function copyText(text: string, says: CopySays): void {
    void navigator.clipboard.writeText(text).then(
        () => new Notice(says.copied),
        () => new Notice(says.failed),
    );
}
