// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { SETTINGS_STORAGE_KEY, UI_STORAGE_KEY } from '../web-storage'
import { getStoredSettings, writeStoredSettings } from './web-preferences-store'
import {
  resetUnsavedWebCohortsForTests,
  WEB_APP_RAIL_COHORT_STORAGE_KEY,
  WEB_DEFAULTS_COHORT_STORAGE_KEY
} from './web-defaults-cohort'

let setItemSpy: MockInstance<Storage['setItem']> | null = null

// Why: vi.restoreAllMocks cannot delete a spy from happy-dom's Storage proxy; mockRestore can.
function denyStorageWrites(denied: (key: string) => boolean): void {
  const setItem = window.localStorage.setItem.bind(window.localStorage)
  setItemSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
    if (denied(key)) {
      throw new DOMException('Storage is full', 'QuotaExceededError')
    }
    setItem(key, value)
  })
}

describe('web app rail default cohort', () => {
  afterEach(() => {
    setItemSpy?.mockRestore()
    setItemSpy = null
    window.localStorage.clear()
    resetUnsavedWebCohortsForTests()
  })

  it('starts App rail and Activity Center off and the sidebar Mobile item shown for a new browser, and preserves explicit choices', () => {
    const fresh = getStoredSettings()
    expect(fresh.experimentalAppRail).toBe(false)
    expect(fresh.experimentalActivityCenter).toBe(false)
    expect(fresh.showMobileButton).toBe(true)

    writeStoredSettings({ ...fresh, theme: 'dark' })
    const reloaded = getStoredSettings()
    expect(reloaded.experimentalAppRail).toBe(false)
    expect(reloaded.experimentalActivityCenter).toBe(false)
    expect(reloaded.showMobileButton).toBe(true)

    writeStoredSettings({
      ...reloaded,
      experimentalAppRail: true,
      experimentalActivityCenter: true
    })
    const turnedOn = getStoredSettings()
    expect(turnedOn.experimentalAppRail).toBe(true)
    expect(turnedOn.experimentalActivityCenter).toBe(true)
  })

  it('keeps the sidebar Mobile item shown by default and preserves explicit hide', () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'dark' }))
    expect(getStoredSettings().showMobileButton).toBe(true)

    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ theme: 'dark', showMobileButton: false })
    )
    expect(getStoredSettings().showMobileButton).toBe(false)
  })

  it('keeps App rail and Activity Center off for an existing browser without a saved choice and keeps explicit opt-in', () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'dark' }))
    expect(getStoredSettings()).toMatchObject({
      experimentalAppRail: false,
      experimentalActivityCenter: false
    })

    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ theme: 'dark', experimentalAppRail: true })
    )
    expect(getStoredSettings()).toMatchObject({
      experimentalAppRail: true,
      experimentalActivityCenter: false
    })

    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ theme: 'dark', experimentalAppRail: true, experimentalActivityCenter: true })
    )
    expect(getStoredSettings().experimentalActivityCenter).toBe(true)
  })

  it('returns readable existing settings when the migration write is denied', () => {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ theme: 'dark' }))
    denyStorageWrites(() => true)

    const settings = getStoredSettings()

    expect(settings.theme).toBe('dark')
    expect(settings.experimentalAppRail).toBe(false)
    expect(settings.showMobileButton).toBe(true)
    expect(JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}')).toEqual({
      theme: 'dark'
    })
  })

  it('returns migrated settings when only the OSC 52 notice write is denied', () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ theme: 'dark', terminalAllowOsc52Clipboard: false })
    )
    denyStorageWrites((key) => key === UI_STORAGE_KEY)

    const settings = getStoredSettings()

    expect(settings.theme).toBe('dark')
    expect(settings.experimentalAppRail).toBe(false)
    expect(window.localStorage.getItem(UI_STORAGE_KEY)).toBeNull()
    expect(window.localStorage.getItem(WEB_DEFAULTS_COHORT_STORAGE_KEY)).toBe('existing')
    expect(window.localStorage.getItem(WEB_APP_RAIL_COHORT_STORAGE_KEY)).toBe('existing')
  })
})
