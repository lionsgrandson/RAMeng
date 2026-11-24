param([Parameter(Mandatory=$true)][string]$RecoveryDirectory)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$expectedRoot=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE '.codex-clean-test\backups\rameng-feedback-20261124'))
$resolvedRoot=(Resolve-Path -LiteralPath $RecoveryDirectory).Path.TrimEnd('\')
if ($resolvedRoot -ne $expectedRoot) { throw 'Only this task recovery directory can be protected' }
$protectedCount=0
foreach ($artifact in (Get-ChildItem -LiteralPath $resolvedRoot -File -Recurse | Where-Object { $_.Extension -in '.json','.sql' })) {
  $resolvedFile=[IO.Path]::GetFullPath($artifact.FullName)
  if (-not $resolvedFile.StartsWith($resolvedRoot+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Artifact escaped recovery directory' }
  $plain=[IO.File]::ReadAllBytes($resolvedFile)
  $cipher=[Security.Cryptography.ProtectedData]::Protect($plain,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $encryptedPath=$resolvedFile+'.dpapi'
  [IO.File]::WriteAllBytes($encryptedPath,$cipher)
  $roundtrip=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($encryptedPath),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $hash=[Security.Cryptography.SHA256]::Create()
  try {
    if ([Convert]::ToBase64String($hash.ComputeHash($plain)) -ne [Convert]::ToBase64String($hash.ComputeHash($roundtrip))) { throw 'Encrypted artifact verification failed' }
  } finally { $hash.Dispose() }
  Remove-Item -LiteralPath $resolvedFile
  $protectedCount++
}
Write-Output "Protected and round-trip verified $protectedCount task recovery artifacts; plaintext copies removed."
