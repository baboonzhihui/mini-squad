import { describe, expect, it } from 'vitest'
import { resolveLocaleSourceKey } from './locale-plural-forms.mjs'
import {
  collectLocalizationKeyReferences,
  hasCatalogKey
} from '../localization/catalog-validation/verify-localization-catalog.mjs'

describe('plural base + _one fallback', () => {
  it('resolves locale plural variants to the base key when en has base and _one only', () => {
    const enEntries = new Map([
      ['items.changed', '{{count}} items changed'],
      ['items.changed_one', '{{count}} item changed'],
      ['plain.label', 'Label']
    ])

    expect(resolveLocaleSourceKey(enEntries, 'ru', 'items.changed_few')).toBe('items.changed')
    expect(resolveLocaleSourceKey(enEntries, 'ru', 'items.changed_many')).toBe('items.changed')
    expect(resolveLocaleSourceKey(enEntries, 'es', 'items.changed_other')).toBe('items.changed')
    expect(resolveLocaleSourceKey(enEntries, 'fr', 'items.changed_many')).toBe('items.changed')
    expect(resolveLocaleSourceKey(enEntries, 'fr', 'items.changed_few')).toBeUndefined()
    expect(resolveLocaleSourceKey(enEntries, 'ru', 'plain.label_few')).toBeUndefined()
  })

  it('accepts derived _other against base + _one while still checking literal _other and missing keys', () => {
    const enEntries = new Map([
      ['items.changed', '{{count}} items changed'],
      ['items.changed_one', '{{count}} item changed']
    ])
    const derived = collectLocalizationKeyReferences(
      'sample.ts',
      "t('items.changed', '{{count}} items changed', { count, defaultValue_one: '{{count}} item changed' })",
      '.'
    )
    const derivedOther = derived.find((ref) => ref.key === 'items.changed_other')
    expect(derivedOther).toBeDefined()
    expect(hasCatalogKey(enEntries, derivedOther)).toBe(true)

    const literal = collectLocalizationKeyReferences(
      'sample.ts',
      "t('items.changed_other', '{{count}} items changed')",
      '.'
    )
    expect(hasCatalogKey(enEntries, literal[0])).toBe(false)

    const missing = collectLocalizationKeyReferences(
      'sample.ts',
      "t('items.added', '{{count}} added', { count, defaultValue_one: '{{count}} added' })",
      '.'
    )
    expect(hasCatalogKey(enEntries, missing[0])).toBe(false)
    expect(hasCatalogKey(enEntries, missing[1])).toBe(false)

    const baseOnly = new Map([['items.changed', '{{count}} items changed']])
    expect(hasCatalogKey(baseOnly, derivedOther)).toBe(false)
  })
})
