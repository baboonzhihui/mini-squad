import { describe, expect, it } from 'vitest'
import { botItemReference } from './bot-item-references'

describe('botItemReference', () => {
  it('writes an item title on one line as a Markdown item link', () => {
    expect(botItemReference('Header [copy]\nis  unclear', 737)).toBe(
      '[Header (copy) is unclear](item:737)'
    )
    expect(botItemReference('Clean C:\\temp\\', 7)).toBe('[Clean C:\\\\temp\\\\](item:7)')
  })
})
