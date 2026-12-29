# Updates the latest published release to the installer just built, the way the app updates itself.
# For a throwaway machine only: it uninstalls the Squad that is there.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Repository)
$ErrorActionPreference = 'Stop'
$appDir = "$env:LOCALAPPDATA\Programs\mini-squad"
$app = "$appDir\mini-squad.exe"

function Invoke-Setup([string]$File, [string[]]$Arguments) {
  $setup = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru
  $null = $setup.Handle # ExitCode stays empty without it.
  if (-not $setup.WaitForExit(300000)) { throw "$File did not finish in 5 minutes" }
  if ($setup.ExitCode -ne 0) { throw "$File exited with $($setup.ExitCode)" }
}

# The uninstaller goes on from a copy of itself after it returns.
Get-ChildItem $appDir -Filter 'Uninstall *.exe' | ForEach-Object { Invoke-Setup $_.FullName '/S' }
$deadline = (Get-Date).AddMinutes(2)
while ((Test-Path $app) -or (Get-Process 'Un_*', 'Au_*' -ErrorAction SilentlyContinue)) {
  if ((Get-Date) -gt $deadline) { throw 'The uninstaller did not finish in 2 minutes' }
  Start-Sleep -Milliseconds 500
}

$published = Join-Path $env:RUNNER_TEMP 'published-release'
gh release download --repo $Repository --pattern 'squad-windows-x64-setup.exe' --dir $published --clobber
if ($LASTEXITCODE -ne 0) { throw 'Could not download the latest release' }
Invoke-Setup "$published\squad-windows-x64-setup.exe" '/S'
$before = @(Get-ChildItem $appDir -Filter '*squad.exe' | Where-Object Name -NotLike 'Uninstall*')
if ($before.Count -ne 1) { throw "The latest release installed $($before.Count) apps" }
Write-Output "Updating $($before[0].Name) $($before[0].VersionInfo.ProductVersion)"

Invoke-Setup (Resolve-Path $Installer).Path '--updated', '/S'
$after = @(Get-ChildItem $appDir -Filter '*squad.exe' | Where-Object Name -NotLike 'Uninstall*')
if ($after.Count -ne 1 -or $after[0].FullName -ne $app) { throw "After the update: $($after.Name -join ', ')" }

$shell = New-Object -ComObject WScript.Shell
$links = "$([Environment]::GetFolderPath('Programs'))\Squad.lnk", "$([Environment]::GetFolderPath('Desktop'))\Squad.lnk"
foreach ($link in $links) {
  if (-not (Test-Path $link)) { throw "$link is gone after the update" }
  $target = $shell.CreateShortcut($link).TargetPath
  if ($target -ne $app) { throw "$link starts $target" }
}
Write-Output "Updated to $($after[0].Name) $($after[0].VersionInfo.ProductVersion), and its shortcuts start it"
