import type { BrowserWindow } from 'electron'
import type {
  LinuxPackageInstallInstructions,
  UpdateCheckOptions,
  UpdateStatus
} from '../../shared/updater/update-status-types'
import type {
  RemoteServerUpdateInstallOptions,
  RemoteServerUpdateInstallResult,
  RemoteServerUpdaterSnapshot,
  RemoteServerUpdateSupport
} from '../../shared/remote-runtime/host-catalog/remote-server-update'
import type { ReleaseBuild, ReleaseChannel } from '../../shared/updater/release-channel'
import type { ReleaseBuildListOptions } from './releases/updater-release-build-cache'
import { UpdaterSetup, type UpdaterSetupOptions } from './lifecycle/updater-setup'
import type { UpdateInstallMode } from './lifecycle/updater-state'
import { setDesktopReportUpdateStatus } from '../orca-profiles/cloud-auth/desktop-client-report'
import { registerUpdaterService } from './updater-service-slot'

const updater = new UpdaterSetup()
const isAutoUpdateSupported = (): boolean => process.platform === 'win32'
setDesktopReportUpdateStatus(() => updater.getUpdateStatus())
registerUpdaterService({
  getUpdateStatus: () => updater.getUpdateStatus(),
  isQuittingForUpdate: () => (isAutoUpdateSupported() ? updater.isQuittingForUpdate() : false),
  isNativeUpdateInstallUnderWay: () =>
    isAutoUpdateSupported() ? updater.isNativeUpdateInstallUnderWay() : false,
  applyTeamPolicyBeforeQuit: () => {
    if (isAutoUpdateSupported()) {
      updater.applyTeamPolicyBeforeQuit()
    }
  },
  applyAutomaticUpdatesSetting: () => {
    if (isAutoUpdateSupported()) {
      updater.applyAutomaticUpdatesSetting()
    }
  }
})

export function resolveUpdateInstallMode(isServeMode: boolean): UpdateInstallMode {
  return updater.resolveUpdateInstallMode(isServeMode)
}

export function getUpdateStatus(): UpdateStatus {
  return updater.getUpdateStatus()
}

export function getRemoteServerUpdateSupport(): RemoteServerUpdateSupport {
  return updater.getRemoteServerUpdateSupport()
}

export function getRemoteServerUpdaterSnapshot(runtimeId: string): RemoteServerUpdaterSnapshot {
  return updater.getRemoteServerUpdaterSnapshot(runtimeId)
}

export function checkForRemoteServerUpdate(
  runtimeId: string,
  options?: UpdateCheckOptions
): RemoteServerUpdaterSnapshot {
  return updater.checkForRemoteServerUpdate(runtimeId, options)
}

export function downloadRemoteServerUpdate(runtimeId: string): RemoteServerUpdaterSnapshot {
  return updater.downloadRemoteServerUpdate(runtimeId)
}

export function installRemoteServerUpdate(
  runtimeId: string,
  options?: RemoteServerUpdateInstallOptions
): RemoteServerUpdateInstallResult {
  return updater.installRemoteServerUpdate(runtimeId, options)
}

export function checkForUpdates(): void {
  if (isAutoUpdateSupported()) {
    updater.checkForUpdates()
  }
}

export function checkForUpdatesFromMenu(options?: UpdateCheckOptions): void {
  if (isAutoUpdateSupported()) {
    updater.checkForUpdatesFromMenu(options)
  }
}

export function applyAutomaticUpdatesSetting(): void {
  if (isAutoUpdateSupported()) {
    updater.applyAutomaticUpdatesSetting()
  }
}

export function downloadUpdate(): void {
  if (isAutoUpdateSupported()) {
    updater.downloadUpdate()
  }
}

export function quitAndInstall(): void {
  if (isAutoUpdateSupported()) {
    updater.quitAndInstall('manual')
  }
}

export function snoozeRequiredUpdate(): Promise<void> {
  return isAutoUpdateSupported() ? updater.snoozeRequiredUpdate() : Promise.resolve()
}

export function isQuittingForUpdate(): boolean {
  return isAutoUpdateSupported() ? updater.isQuittingForUpdate() : false
}

export function isNativeUpdateInstallUnderWay(): boolean {
  return isAutoUpdateSupported() ? updater.isNativeUpdateInstallUnderWay() : false
}

export function applyTeamPolicyBeforeQuit(): void {
  if (isAutoUpdateSupported()) {
    updater.applyTeamPolicyBeforeQuit()
  }
}

export async function getLinuxPackageInstallInstructions(): Promise<LinuxPackageInstallInstructions> {
  return updater.getLinuxPackageInstallInstructions()
}

export async function showLinuxPackage(): Promise<void> {
  return updater.showLinuxPackage()
}

export async function listAvailableReleaseBuilds(
  channel: ReleaseChannel,
  options?: ReleaseBuildListOptions
): Promise<ReleaseBuild[]> {
  return isAutoUpdateSupported() ? updater.listAvailableReleaseBuilds(channel, options) : []
}

export function dismissNudge(): void {
  updater.dismissNudge()
}

export function dismissAvailableUpdate(): void {
  updater.dismissAvailableUpdate()
}

export function setupAutoUpdater(
  mainWindow: BrowserWindow | null,
  opts?: UpdaterSetupOptions
): void {
  if (isAutoUpdateSupported()) {
    updater.setupAutoUpdater(mainWindow, opts)
  }
}
