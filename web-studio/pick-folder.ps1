param(
  [string]$Title = "Pick your project's folder",
  [string]$InitialDir = ""
)

Add-Type -AssemblyName System.Windows.Forms
$asm = [System.Windows.Forms.OpenFileDialog].Assembly
$iFileDialog = $asm.GetType('System.Windows.Forms.FileDialogNative+IFileDialog')
$iShellItem = $asm.GetType('System.Windows.Forms.FileDialogNative+IShellItem')
$sigdnType = $asm.GetType('System.Windows.Forms.FileDialogNative+SIGDN')
$fileDialogType = [System.Windows.Forms.FileDialog]

$createVistaDialog = $fileDialogType.GetMethod('CreateVistaDialog', [System.Reflection.BindingFlags]'NonPublic,Instance')
$onBeforeVistaDialog = $fileDialogType.GetMethod('OnBeforeVistaDialog', [System.Reflection.BindingFlags]'NonPublic,Instance')
$getOptions = $fileDialogType.GetMethod('GetOptions', [System.Reflection.BindingFlags]'NonPublic,Instance')
$setOptions = $iFileDialog.GetMethod('SetOptions')
$fosPickFolders = [uint32]0x20

$ofd = New-Object System.Windows.Forms.OpenFileDialog
$ofd.Title = $Title
if ($InitialDir -and (Test-Path $InitialDir)) {
  $ofd.InitialDirectory = $InitialDir
}

$vistaDialog = $createVistaDialog.Invoke($ofd, @())
$onBeforeVistaDialog.Invoke($ofd, @($vistaDialog)) | Out-Null
$opts = ([uint32]$getOptions.Invoke($ofd, @())) -bor $fosPickFolders
$setOptions.Invoke($vistaDialog, @($opts)) | Out-Null

$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false

$show = $iFileDialog.GetMethod('Show')
$hr = $show.Invoke($vistaDialog, @($owner.Handle))
$owner.Dispose()

if ($hr -eq 0) {
  $getResult = $iFileDialog.GetMethod('GetResult')
  $resArgs = @($null)
  $getResult.Invoke($vistaDialog, $resArgs) | Out-Null
  $item = $resArgs[0]
  if ($item) {
    $sigdnFileSysPath = [Enum]::Parse($sigdnType, 'SIGDN_FILESYSPATH')
    $getDisplayName = $iShellItem.GetMethod('GetDisplayName')
    $nameArgs = @($sigdnFileSysPath, [string]$null)
    $getDisplayName.Invoke($item, $nameArgs) | Out-Null
    Write-Output $nameArgs[1]
  }
}
