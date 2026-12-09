# Bridge to Windows media sessions (SMTC).
#   media.ps1 watch          -> prints one JSON line per second
#   media.ps1 <command>      -> toggle | next | prev, then exits
#   media.ps1 seek <seconds>
param([string]$Mode = "watch", [double]$Arg = 0, [string]$SourceKey = "", [string]$ConfigPath = "")

$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  $t.Result
}

$MgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$PropsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$AsStreamForRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 }
$StreamType =[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$mgr = Await ($MgrType::RequestAsync()) $MgrType

# Manual selection follows the app id Windows reports. Automatic mode keeps Spotify's priority.
function Select-MediaSession($all, [string]$preferred, $current) {
  $playing = { param($x) $x.GetPlaybackInfo().PlaybackStatus -eq 4 }
  if ($preferred) {
    $matching = @($all | Where-Object { $_.SourceAppUserModelId -ceq $preferred })
    $preferredPlaying = $matching | Where-Object { (& $playing $_) } | Select-Object -First 1
    if ($preferredPlaying) { return $preferredPlaying }
    if ($matching.Count) { return $matching[0] }
  }
  $sp = $all | Where-Object { $_.SourceAppUserModelId -like '*Spotify*' } | Select-Object -First 1
  if ($sp -and (& $playing $sp)) { return $sp }
  $other = $all | Where-Object { (& $playing $_) } | Select-Object -First 1
  if ($other) { return $other }
  if ($sp) { return $sp }
  $current
}

# "like": Spotify's own shortcut (Alt+Shift+B) sent to its window, then focus goes back
if ($Mode -eq "like") {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
  $sp = Get-Process Spotify | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $sp) { exit }
  $prev = [Win]::GetForegroundWindow()
  $h = $sp.MainWindowHandle
  $wasMin = [Win]::IsIconic($h)
  # a bare Alt tap lets Windows hand focus to another app
  [Win]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [Win]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  if ($wasMin) { [Win]::ShowWindow($h, 4) | Out-Null }
  [Win]::SetForegroundWindow($h) | Out-Null
  Start-Sleep -Milliseconds 150
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait("%+b")
  Start-Sleep -Milliseconds 150
  if ($wasMin) { [Win]::ShowWindow($h, 6) | Out-Null }
  [Win]::SetForegroundWindow($prev) | Out-Null
  exit
}

if ($Mode -ne "watch") {
  $source = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($SourceKey))
  $sameSource = @($mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -ceq $source })
  if ($sameSource.Count -ne 1) { exit }
  $s = $sameSource[0]
  if ($s) {
    $info = $s.GetPlaybackInfo()
    $controls = $info.Controls
    switch ($Mode) {
      "toggle" {
        if ($controls.IsPlayPauseToggleEnabled) { Await ($s.TryTogglePlayPauseAsync()) ([bool]) | Out-Null }
        elseif ($info.PlaybackStatus -eq 4 -and $controls.IsPauseEnabled) { Await ($s.TryPauseAsync()) ([bool]) | Out-Null }
        elseif ($info.PlaybackStatus -ne 4 -and $controls.IsPlayEnabled) { Await ($s.TryPlayAsync()) ([bool]) | Out-Null }
      }
      "next" { if ($controls.IsNextEnabled) { Await ($s.TrySkipNextAsync()) ([bool]) | Out-Null } }
      "prev" { if ($controls.IsPreviousEnabled) { Await ($s.TrySkipPreviousAsync()) ([bool]) | Out-Null } }
      "seek" { if ($controls.IsPlaybackPositionEnabled) { Await ($s.TryChangePlaybackPositionAsync([long]($Arg * 10000000))) ([bool]) | Out-Null } }
    }
  }
  exit
}

$lastKey = ""
$art = $null
$preferred = ""
$configStamp = ""
while ($true) {
  if ($ConfigPath) {
    try {
      $file = Get-Item -LiteralPath $ConfigPath -ErrorAction Stop
      $stamp = "$($file.LastWriteTimeUtc.Ticks):$($file.Length)"
      if ($configStamp -ne $stamp) {
        $settings = Get-Content -Raw -LiteralPath $ConfigPath -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
        $preferred = if ($settings.mediaSource -is [string] -and $settings.mediaSource.Length -le 1024 -and $settings.mediaSource -notmatch '[\x00-\x1f\x7f]') { $settings.mediaSource } else { "" }
        $configStamp = $stamp
      }
    } catch { } # A settings-file replacement can coincide with a scan. Retry next time.
  }
  $all = @($mgr.GetSessions())
  $sources = @($all | ForEach-Object { $_.SourceAppUserModelId })
  $s = Select-MediaSession $all $preferred ($mgr.GetCurrentSession())
  if (-not $s) {
    Write-Output (ConvertTo-Json -Compress -InputObject @{ active = $false; sources = $sources; preferred = $preferred })
  } else {
    $p = Await ($s.TryGetMediaPropertiesAsync()) $PropsType
    $source = $s.SourceAppUserModelId
    $key = "$source|$($p.Title)|$($p.Artist)"
    if ($key -ne $lastKey) { $lastKey = $key; $art = $null }
    # Spotify often sets the thumbnail a moment after the title, so keep trying until we get bytes
    if (-not $art -and $p.Thumbnail) {
      $rs = Await ($p.Thumbnail.OpenReadAsync()) $StreamType
      if ($rs) {
        # PowerShell 5 can't resolve this overload on a COM object, so call it through reflection
        $st = $AsStreamForRead.Invoke($null, @($rs))
        $ms = New-Object System.IO.MemoryStream
        $st.CopyTo($ms); $st.Dispose()
        if ($ms.Length -gt 0) { $art = "data:image/jpeg;base64," + [Convert]::ToBase64String($ms.ToArray()) }
      }
    }
    $tl = $s.GetTimelineProperties()
    $info = $s.GetPlaybackInfo()
    $playing = $info.PlaybackStatus -eq 4
    $controls = $info.Controls
    $unique = @($sources | Where-Object { $_ -ceq $source }).Count -eq 1
    $out = [ordered]@{
      active   = $true
      title    = $p.Title
      artist   = $p.Artist
      playing  = $playing
      position = $tl.Position.TotalSeconds
      duration = $tl.EndTime.TotalSeconds
      updated  = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      art      = $art
      source   = $source
      sources  = $sources
      preferred = $preferred
      controls = @{
        toggle = [bool]($unique -and ($controls.IsPlayPauseToggleEnabled -or ($playing -and $controls.IsPauseEnabled) -or (-not $playing -and $controls.IsPlayEnabled)))
        next   = [bool]($unique -and $controls.IsNextEnabled)
        prev   = [bool]($unique -and $controls.IsPreviousEnabled)
        seek   = [bool]($unique -and $controls.IsPlaybackPositionEnabled)
      }
    }
    Write-Output ($out | ConvertTo-Json -Compress)
  }
  Start-Sleep -Milliseconds 1000
}
