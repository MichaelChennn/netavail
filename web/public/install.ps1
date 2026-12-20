# Installs the latest netavail release on Windows:
#   powershell -ExecutionPolicy ByPass -c "irm https://michaelchennn.github.io/netavail/install.ps1 | iex"
# NETAVAIL_INSTALL_DIR: where to put netavail.exe (default ~\.local\bin), added to the user PATH
# NETAVAIL_DOWNLOAD_URL: where the release archives are (default the latest GitHub Release)

# Everything runs in one block, so a download cut short runs nothing
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $base = if ($env:NETAVAIL_DOWNLOAD_URL) { $env:NETAVAIL_DOWNLOAD_URL } else { 'https://github.com/MichaelChennn/netavail/releases/latest/download' }
  $dir = if ($env:NETAVAIL_INSTALL_DIR) { $env:NETAVAIL_INSTALL_DIR } else { Join-Path $HOME '.local\bin' }

  # Windows on ARM runs the x86_64 build through emulation
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'netavail-install: no build for 32-bit Windows' }
  $name = 'netavail-x86_64-pc-windows-msvc'

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    $zip = Join-Path $tmp "$name.zip"
    Write-Host "netavail-install: downloading $name.zip"
    Invoke-WebRequest "$base/$name.zip" -OutFile $zip -UseBasicParsing
    Invoke-WebRequest "$base/$name.zip.sha256" -OutFile "$zip.sha256" -UseBasicParsing
    $want = ((Get-Content "$zip.sha256" -Raw).Trim() -split '\s+')[0]
    $got = (Get-FileHash $zip -Algorithm SHA256).Hash
    if ($got -ne $want) { throw "netavail-install: checksum of $name.zip does not match" }

    Expand-Archive $zip -DestinationPath $tmp
    New-Item -ItemType Directory -Force $dir | Out-Null
    Copy-Item (Join-Path $tmp "$name\netavail.exe") $dir -Force
  } finally {
    Remove-Item $tmp -Recurse -Force
  }
  $exe = Join-Path $dir 'netavail.exe'
  Write-Host "netavail-install: installed $(& $exe --version) to $exe"

  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (($userPath -split ';') -notcontains $dir) {
    $newPath = if ($userPath) { "$dir;$userPath" } else { $dir }
    [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
    $env:Path = "$dir;$env:Path"
    Write-Host "netavail-install: added $dir to your PATH; open a new terminal to use netavail"
  }
}
