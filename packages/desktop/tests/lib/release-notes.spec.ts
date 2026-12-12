import { plainReleaseNotes } from '../../shared/releaseNotes'

describe('release notes as plain text', () => {
    it('drops the Markdown marks and keeps the text', () => {
        expect(plainReleaseNotes('## Title — New\r\n\r\n\r\n\r\n### New\r\n- **Filter**: use `LT` / `RT`.\r\n  * see [the guide](https://example.com/a)\r\n\r\n---\r\n![shot](x.png)\r\n> note'))
            .toBe('Title — New\n\nNew\n• Filter: use LT / RT.\n  • see the guide\n\nnote')
    })

    it('leaves ordinary text alone', () => {
        expect(plainReleaseNotes('2 * 3 = 6, file_name_here, issue #12, C# and a-b')).toBe('2 * 3 = 6, file_name_here, issue #12, C# and a-b')
        expect(plainReleaseNotes('')).toBe('')
    })
})
