/** Release notes come in Markdown: this leaves plain text, without its marks, for a dialog that shows text only. */
export function plainReleaseNotes(markdown: string): string {
    return markdown
        .replace(/\r\n?/g, '\n')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/^ {0,3}(`{3,}|~{3,}).*$/gm, '')
        .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, '')
        .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
        .replace(/^ {0,3}#{1,6}[ \t]+/gm, '')
        .replace(/^ {0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, '')
        .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ')
        .replace(/^ {0,3}>[ \t]?/gm, '')
        .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2')
        .replace(/`([^`\n]+)`/g, '$1')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}
