import { describe, expect, it } from 'vitest'
import {
  compareExtraction,
  evaluateUnreferencedBaseline
} from './verify-localization-extraction.mjs'

describe('verify-localization-extraction rules', () => {
  it('allows one-way standalone Orca to Squad rename while still flagging reverse and lowercase drift', () => {
    const result = compareExtraction(
      {
        brandUnchanged: 'Add this to Orca or another app',
        brandRenamed: 'Open Orca settings',
        brandReverse: 'Open Squad settings',
        lowerConfig: 'Edit orca.yaml to configure',
        lowerCommand: 'Run orca status',
        compoundWord: 'Read OrcaDocs'
      },
      {
        brandUnchanged: 'Add this to Orca or another app',
        brandRenamed: 'Open Squad settings',
        brandReverse: 'Open Orca settings',
        lowerConfig: 'Edit Squad.yaml to configure',
        lowerCommand: 'Run Squad status',
        compoundWord: 'Read SquadDocs'
      }
    )

    expect(result.fallbackDrift).toEqual([
      'brandReverse',
      'lowerConfig',
      'lowerCommand',
      'compoundWord'
    ])
  })

  it('accepts missing _other only when base and _one exist and base matches _other', () => {
    const result = compareExtraction(
      {
        valid_one: '{{count}} file',
        valid_other: '{{count}} files',
        diffText_one: '{{count}} item',
        diffText_other: '{{count}} items',
        noOne_other: '{{count}} days',
        nested_one_other: '{{count}} rows'
      },
      {
        valid: '{{count}} files',
        valid_one: '{{count}} file',
        diffText: '{{count}} things',
        diffText_one: '{{count}} item',
        noOne: '{{count}} days',
        nested_one: '{{count}} rows',
        nested_one_one: '{{count}} row'
      }
    )

    expect(result.missingFromEnglish).toEqual(['diffText_other', 'noOne_other', 'nested_one_other'])
  })

  it('reports only newly unreferenced keys as failures and marks stale baseline keys', () => {
    const evaluated = evaluateUnreferencedBaseline(
      ['legacy.one', 'brand.new'],
      ['legacy.one', 'reused.key']
    )

    expect(evaluated).toEqual({
      newUnreferenced: ['brand.new'],
      staleBaseline: ['reused.key']
    })
  })
})
