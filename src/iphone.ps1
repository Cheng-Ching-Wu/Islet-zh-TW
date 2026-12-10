# iPhone over Bluetooth LE (zh-TW fork): connects to the paired iPhone's ANCS (notifications) and AMS (now
# playing) and only moves bytes. src/iphone-protocol.js reads and writes them; src/iphone.js runs this.
# Out, one JSON line each:  {"t":"state","s":"searching|connected|away|nophone|nobt|radiooff|error","name":"..."}
#                           {"t":"ns"|"ds"|"eu","h":"<hex>"}   Notification Source, Data Source, Entity Update
# In, one line each:        ctrl <hex>   (ANCS Control Point)    ent <hex>   (AMS Entity Update)
#                           remote <n>   (AMS Remote Command)    read <hex> (AMS Entity Attribute, the
#                           whole current value: iOS only sends track details when they change) -> {"t":"ea","q":"<hex>","h":"<hex>"}
#                           quit
param([int]$ParentPid = 0)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$toArray = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions].GetMethods() | Where-Object { $_.Name -eq "ToArray" -and $_.GetParameters().Count -eq 1 }
function Buf([string]$h) { [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer([byte[]]($h -split '(..)' -ne '' | ForEach-Object { [Convert]::ToByte($_, 16) })) }

# Windows PowerShell can't subscribe to WinRT events, and reading stdin would block the loop: a small class
# collects GATT notifications (bound below with CreateDelegate) and stdin lines into queues the loop drains
Add-Type -TypeDefinition @"
using System; using System.Collections.Concurrent; using System.Threading;
public class IsletSink {
  public string Kind; public ConcurrentQueue<object> Q;
  public IsletSink(string kind, ConcurrentQueue<object> q) { Kind = kind; Q = q; }
  public void On(object sender, object args) { Q.Enqueue(new object[] { Kind, args }); }
}
public static class IsletStdin {
  public static ConcurrentQueue<string> Lines = new ConcurrentQueue<string>();
  public static void Start() {
    var t = new Thread(() => { string l; while ((l = Console.In.ReadLine()) != null) Lines.Enqueue(l); Lines.Enqueue("quit"); });
    t.IsBackground = true; t.Start();
  }
}
"@
[IsletStdin]::Start()

$NS = "Windows.Devices.Bluetooth.GenericAttributeProfile"
$LE = [Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$Adapter = [Windows.Devices.Bluetooth.BluetoothAdapter, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$Radio = [Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType = WindowsRuntime]
$DI = [Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$DIC = [Windows.Devices.Enumeration.DeviceInformationCollection, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$Acc = [Windows.Devices.Enumeration.DeviceAccessStatus, Windows.Devices.Enumeration, ContentType = WindowsRuntime]
$Cache = [Windows.Devices.Bluetooth.BluetoothCacheMode, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$Status = [Windows.Devices.Bluetooth.BluetoothConnectionStatus, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$SvcR = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$ChR = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristicsResult, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$Open = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattOpenStatus, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$RR = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattReadResult, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$WR = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattWriteResult, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$CCCD = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattClientCharacteristicConfigurationDescriptorValue, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$Share = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattSharingMode, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$GC = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattCharacteristic, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$GV = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattValueChangedEventArgs, Windows.Devices.Bluetooth, ContentType = WindowsRuntime]
$Handler = [Windows.Foundation.TypedEventHandler`2, Windows.Foundation, ContentType = WindowsRuntime].MakeGenericType($GC, $GV)
$ANCS = [guid]"7905F431-B5CE-4E99-A40F-4B1E122D00D0"; $AMS = [guid]"89D3502B-0F36-433A-8EF4-C502AD55F8DC"
$CH = @{ ns = [guid]"9FBF120D-6301-42D9-8C58-25E699A21DBD"; ctrl = [guid]"69D1D8F3-45E1-49A8-9821-9BBDFDAAD9D9"; ds = [guid]"22EAC6E9-24D6-4BB5-BE44-B36ACE7C7BFB"
  remote = [guid]"9B3C81D8-57B1-4A8A-B8DF-0E56F7CA51C2"; eu = [guid]"2F7CABCE-808D-411F-9A0C-BB92BA96C102"; ea = [guid]"C6B2F38C-23AB-46D8-A6AB-A3A870BBD5D7" }

$queue = New-Object 'System.Collections.Concurrent.ConcurrentQueue[object]'
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
$script:state = ""
function State([string]$s, [string]$name = "") { if ($s -ne $script:state) { $script:state = $s; Say @{ t = "state"; s = $s; name = $name } } }

$script:dev = $null; $script:chars = @{}; $script:subscribed = @()
function Service($dev, [guid]$id) {
  $s = (Await ($dev.GetGattServicesForUuidAsync($id, $Cache::Uncached)) $SvcR).Services | Select-Object -First 1
  if (-not $s) { return $null }
  if ((Await ($s.RequestAccessAsync()) $Acc) -ne "Allowed") { return $null }
  [void](Await ($s.OpenAsync($Share::SharedReadAndWrite)) $Open)
  if ($s.Session) { $s.Session.MaintainConnection = $true }
  $s
}
function Characteristic($svc, [string]$key) {
  $c = (Await ($svc.GetCharacteristicsForUuidAsync($CH[$key], $Cache::Uncached)) $ChR).Characteristics | Select-Object -First 1
  if ($c) { $script:chars[$key] = $c }
  $c
}
function Subscribe([string]$key) {
  $c = $script:chars[$key]
  if (-not $c) { return }
  if ($script:subscribed -notcontains $key) {
    [void]$c.add_ValueChanged([Delegate]::CreateDelegate($Handler, (New-Object IsletSink $key, $queue), [IsletSink].GetMethod("On")))
    $script:subscribed += $key
  }
  [void](Await ($c.WriteClientCharacteristicConfigurationDescriptorWithResultAsync($CCCD::Notify)) $WR)
}
function Write-Char([string]$key, [string]$h) {
  $c = $script:chars[$key]
  if ($c -and $h -match '^([0-9a-fA-F]{2})+$') { [void](Await ($c.WriteValueWithResultAsync((Buf $h))) $WR) }
}

# find the paired iPhone and subscribe; $false when it isn't there (yet)
function Connect {
  $adapter = Await ($Adapter::GetDefaultAsync()) $Adapter
  if (-not $adapter -or -not $adapter.IsLowEnergySupported) { State "nobt"; return $false }
  $radio = Await ($adapter.GetRadioAsync()) $Radio
  if ($radio -and $radio.State -ne "On") { State "radiooff"; return $false }
  $paired = Await ($DI::FindAllAsync($LE::GetDeviceSelectorFromPairingState($true))) $DIC
  $phones = @($paired | Where-Object { $_.Name -match 'iPhone|iPad' })
  if (-not $phones.Count) { State "nophone"; return $false }
  State "searching"
  foreach ($info in $phones) {
    $dev = Await ($LE::FromIdAsync($info.Id)) $LE
    if (-not $dev) { continue }
    $ancs = Service $dev $ANCS; $ams = Service $dev $AMS
    if (-not $ancs -and -not $ams) { continue }
    $script:dev = $dev; $script:name = $info.Name; $script:chars = @{}; $script:subscribed = @()
    if ($ancs) { foreach ($k in "ns", "ctrl", "ds") { [void](Characteristic $ancs $k) } }
    if ($ams) { foreach ($k in "remote", "eu", "ea") { [void](Characteristic $ams $k) } }
    Resubscribe
    return $true
  }
  State "nophone"
  $false
}
# Data Source before Notification Source (Apple's order); AMS forgets its registrations on every disconnect
function Resubscribe { foreach ($k in "ds", "ns", "eu", "remote") { Subscribe $k }; State "connected" $script:name }

$next = [DateTime]::MinValue; $wasConnected = $false
while ($true) {
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  try {
    if (-not $script:dev) {
      if ([DateTime]::Now -ge $next) { $next = [DateTime]::Now.AddSeconds(10); [void](Connect); $wasConnected = $true }
    } else {
      # out of range and back: Windows reconnects by itself (MaintainConnection); subscribe again
      $now = $script:dev.ConnectionStatus -eq $Status::Connected
      if (-not $now -and $wasConnected) { State "away" $script:name }
      if ($now -and -not $wasConnected) { Resubscribe }
      $wasConnected = $now
    }
    $item = $null
    while ($queue.TryDequeue([ref]$item)) { Say @{ t = $item[0]; h = (-join ([byte[]]$toArray.Invoke($null, @($item[1].CharacteristicValue)) | ForEach-Object { $_.ToString("x2") })) } }
    $line = $null
    while ([IsletStdin]::Lines.TryDequeue([ref]$line)) {
      $cmd, $arg = $line.Trim() -split ' ', 2
      if ($cmd -eq "quit") { exit }
      elseif ($cmd -eq "ctrl") { Write-Char "ctrl" $arg }
      elseif ($cmd -eq "ent") { Write-Char "eu" $arg }
      elseif ($cmd -eq "read" -and $script:chars["ea"] -and $arg -match '^[0-9a-fA-F]{4}$') {
        Write-Char "ea" $arg
        $r = Await ($script:chars["ea"].ReadValueAsync($Cache::Uncached)) $RR
        if ($r.Status -eq "Success") { Say @{ t = "ea"; q = $arg; h = (-join ([byte[]]$toArray.Invoke($null, @($r.Value)) | ForEach-Object { $_.ToString("x2") })) } }
      }
      elseif ($cmd -eq "remote" -and $arg -match '^[0-9]{1,2}$') { Write-Char "remote" ([int]$arg).ToString("x2") }
    }
  } catch {
    State "error"
    [Console]::Error.WriteLine($_.Exception.Message)
    $script:dev = $null; $next = [DateTime]::Now.AddSeconds(15)
  }
  Start-Sleep -Milliseconds 60
}
