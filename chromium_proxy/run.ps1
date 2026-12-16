#requires -Version 5.1
# Chromium для Windows 11: локаль en-US с русским языком, выход через локальный
# HTTP->SOCKS5 мост, постоянный профиль. Аналог chromium_proxy/run.sh.
#
# Запуск (дополнительные аргументы передаются Chromium как есть):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
#   pwsh -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
#
# Часовой пояс на Windows Chromium берёт из системы: TZ в Windows искажает пояс
# (см. Chromium issue 40200249), поэтому унаследованный TZ очищается.
# Для America/New_York смените часовой пояс в параметрах Windows.
# Python/Node не нужны: мост компилируется через Add-Type.

$ErrorActionPreference = 'Stop'

function Get-StringSha256 {
    param([string]$Value)

    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Value)
        $hash = $sha.ComputeHash($bytes)
        return ([System.BitConverter]::ToString($hash)).Replace('-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Get-SocksProxyFromEnvFile {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return '' }
    $text = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
    $value = ''
    foreach ($line in ($text -split '\r?\n')) {
        $m = [regex]::Match($line, '^[ \t]*(?:export[ \t]+)?SOCKS_PROXY[ \t]*=(.*)$')
        if (-not $m.Success) { continue }
        $candidate = $m.Groups[1].Value.Trim()
        if ($candidate.Length -ge 2) {
            $first = $candidate[0]
            $last = $candidate[$candidate.Length - 1]
            if ((($first -eq '"') -and ($last -eq '"')) -or (($first -eq "'") -and ($last -eq "'"))) {
                $candidate = $candidate.Substring(1, $candidate.Length - 2)
            }
        }
        $value = $candidate
    }
    return $value
}

function Get-SocksProxy {
    param([string]$ScriptDir)

    $fromEnv = [Environment]::GetEnvironmentVariable('SOCKS_PROXY', 'Process')
    if (-not [string]::IsNullOrEmpty($fromEnv)) { return $fromEnv }
    $file = Join-Path $ScriptDir 'proxy.env'
    return Get-SocksProxyFromEnvFile -Path $file
}

function Assert-SocksProxy {
    param([string]$Proxy)

    $uri = $null
    if (-not [System.Uri]::TryCreate($Proxy, [System.UriKind]::Absolute, [ref]$uri)) {
        throw 'Некорректный SOCKS_PROXY (ожидается socks5:// или socks5h://)'
    }
    if (($uri.Scheme -ne 'socks5') -and ($uri.Scheme -ne 'socks5h')) {
        throw 'Некорректный SOCKS_PROXY (ожидается socks5:// или socks5h://)'
    }
    if ([string]::IsNullOrEmpty($uri.Host)) {
        throw 'В SOCKS_PROXY не указан хост'
    }
}

function Find-Chromium {
    param([string]$ScriptDir)

    $rawExplicit = $env:CHROMIUM_BIN
    if (-not [string]::IsNullOrWhiteSpace($rawExplicit)) {
        $explicit = $rawExplicit.Trim().Trim([char]'"')
        if (Test-Path -LiteralPath $explicit -PathType Leaf) {
            return [System.IO.Path]::GetFullPath($explicit)
        }
        throw "CHROMIUM_BIN указывает на несуществующий файл: $explicit"
    }

    $candidates = New-Object 'System.Collections.Generic.List[string]'
    $localAppData = $env:LOCALAPPDATA
    if (-not [string]::IsNullOrEmpty($localAppData)) {
        $candidates.Add((Join-Path $localAppData 'Chromium\Application\chrome.exe'))
    }
    $programFiles = $env:ProgramFiles
    if (-not [string]::IsNullOrEmpty($programFiles)) {
        $candidates.Add((Join-Path $programFiles 'Chromium\Application\chrome.exe'))
    }
    $programW6432 = [Environment]::GetEnvironmentVariable('ProgramW6432')
    if ((-not [string]::IsNullOrEmpty($programW6432)) -and ($programW6432 -ne $programFiles)) {
        $candidates.Add((Join-Path $programW6432 'Chromium\Application\chrome.exe'))
    }
    $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
    if (-not [string]::IsNullOrEmpty($programFilesX86)) {
        $candidates.Add((Join-Path $programFilesX86 'Chromium\Application\chrome.exe'))
    }
    if (-not [string]::IsNullOrEmpty($ScriptDir)) {
        $candidates.Add((Join-Path $ScriptDir 'chromium\chrome.exe'))
        $candidates.Add((Join-Path $ScriptDir 'chrome-win\chrome.exe'))
    }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return [System.IO.Path]::GetFullPath($candidate)
        }
    }
    $cmd = Get-Command -Name 'chromium.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $cmd) { return $cmd.Source }
    throw 'Chromium не найден. Установите его или задайте переменную CHROMIUM_BIN (полный путь к chrome.exe).'
}

function Normalize-DirectoryPath {
    param([string]$Path)

    if ([string]::IsNullOrEmpty($Path)) { return '' }
    try { $full = [System.IO.Path]::GetFullPath($Path) } catch { $full = $Path }
    $full = $full.Trim([char]'"')
    return $full.TrimEnd([char[]]@('\', '/'))
}

function Get-CommandLineProfileDir {
    param([string]$CommandLine)

    if ([string]::IsNullOrEmpty($CommandLine)) { return '' }
    $m = [regex]::Match($CommandLine, '--user-data-dir=(?:"([^"]+)"|([^\s]+))', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    if (-not $m.Success) { return '' }
    if ($m.Groups[1].Success) { return $m.Groups[1].Value }
    return $m.Groups[2].Value
}

function Test-ProfileRunning {
    param([string]$ProfileDir)

    $target = Normalize-DirectoryPath -Path $ProfileDir
    $processes = @()
    try {
        $processes = @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'chrome.exe' OR Name = 'chromium.exe'" -ErrorAction Stop)
    } catch {
        try {
            $processes = @(Get-WmiObject -Class Win32_Process -Filter "Name = 'chrome.exe' OR Name = 'chromium.exe'" -ErrorAction Stop)
        } catch {
            $processes = @(Get-Process -Name chrome, chromium -ErrorAction SilentlyContinue)
        }
    }
    foreach ($proc in $processes) {
        $commandLine = $null
        $prop = $proc.PSObject.Properties['CommandLine']
        if ($null -ne $prop) { $commandLine = $prop.Value }
        if ([string]::IsNullOrEmpty($commandLine)) { continue }
        $dir = Get-CommandLineProfileDir -CommandLine $commandLine
        if ([string]::IsNullOrEmpty($dir)) { continue }
        if ([string]::Equals((Normalize-DirectoryPath -Path $dir), $target, [System.StringComparison]::OrdinalIgnoreCase)) {
            return $true
        }
    }
    return $false
}

function Read-BridgeState {
    param([string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try {
        $text = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8).Trim()
    } catch {
        return $null
    }
    $parts = $text.Split([char]9)
    if ($parts.Length -ne 4) { return $null }
    if ($parts[0] -notmatch '^[1-9][0-9]{0,9}$') { return $null }
    if ($parts[1] -notmatch '^[1-9][0-9]{0,4}$') { return $null }
    if ($parts[2] -notmatch '^[0-9a-fA-F]{64}$') { return $null }
    if ($parts[3] -notmatch '^[0-9]{1,20}$') { return $null }
    try {
        $pidValue = [int]$parts[0]
        $portValue = [int]$parts[1]
        $startValue = [long]$parts[3]
    } catch {
        return $null
    }
    if ($portValue -gt 65535) { return $null }
    return [pscustomobject]@{
        Pid = $pidValue
        Port = $portValue
        Hash = $parts[2]
        Start = $startValue
        Raw = $text
    }
}

function Get-ProcessStartTicks {
    param([int]$ProcessId)

    try {
        $proc = Get-Process -Id $ProcessId -ErrorAction Stop
        return $proc.StartTime.ToUniversalTime().Ticks
    } catch {
        return $null
    }
}

function Test-TcpPort {
    param([int]$Port)

    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync('127.0.0.1', $Port)
        if (-not $task.Wait(1000)) { return $false }
        return (-not $task.IsFaulted) -and (-not $task.IsCanceled)
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Test-BridgeReuse {
    param([string]$StatePath, [string]$ProxyHash)

    $state = Read-BridgeState -Path $StatePath
    if ($null -eq $state) { return $null }
    if ($state.Hash -ne $ProxyHash) { return $null }
    $ticks = Get-ProcessStartTicks -ProcessId $state.Pid
    if (($null -eq $ticks) -or ([long]$ticks -ne [long]$state.Start)) { return $null }
    if (-not (Test-TcpPort -Port $state.Port)) { return $null }
    return $state
}

function Enter-BridgeMutex {
    param([string]$Name)

    $mutex = New-Object System.Threading.Mutex -ArgumentList @($false, $Name)
    try {
        $acquired = $mutex.WaitOne(30000)
    } catch [System.Threading.AbandonedMutexException] {
        $acquired = $true
    } catch {
        $mutex.Dispose()
        throw
    }
    if (-not $acquired) {
        $mutex.Dispose()
        throw "Не удалось получить блокировку $Name за 30 с"
    }
    return $mutex
}

function Exit-BridgeMutex {
    param([System.Threading.Mutex]$Mutex)

    if ($null -eq $Mutex) { return }
    try { $Mutex.ReleaseMutex() } catch { }
    try { $Mutex.Dispose() } catch { }
}

function Write-BridgeState {
    param([string]$Path, [string]$Record)

    $directory = [System.IO.Path]::GetDirectoryName($Path)
    if (-not [string]::IsNullOrEmpty($directory)) {
        if (-not (Test-Path -LiteralPath $directory -PathType Container)) {
            New-Item -ItemType Directory -Path $directory -Force | Out-Null
        }
    }
    $tmp = "$Path.$PID.tmp"
    $utf8 = New-Object System.Text.UTF8Encoding -ArgumentList $false
    [System.IO.File]::WriteAllText($tmp, $Record, $utf8)
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        try {
            [System.IO.File]::Replace($tmp, $Path, $null)
        } catch {
            [System.IO.File]::Copy($tmp, $Path, $true)
            [System.IO.File]::Delete($tmp)
        }
    } else {
        [System.IO.File]::Move($tmp, $Path)
    }
}

function Start-BridgeProcess {
    param([string]$Proxy, [string]$StatePath, [string]$LogPath, [string]$ScriptPath)

    $powerShellExe = (Get-Process -Id $PID).Path
    if ([string]::IsNullOrEmpty($powerShellExe)) { $powerShellExe = 'powershell.exe' }
    $hostName = [System.IO.Path]::GetFileName($powerShellExe).ToLowerInvariant()
    if (($hostName -eq 'powershell_ise.exe') -and (-not [string]::IsNullOrEmpty($PSHOME))) {
        $consoleHost = Join-Path $PSHOME 'powershell.exe'
        if (Test-Path -LiteralPath $consoleHost -PathType Leaf) {
            $powerShellExe = $consoleHost
        } else {
            $powerShellExe = 'powershell.exe'
        }
    }

    $names = @('FLOWRA_BRIDGE_PROXY', 'FLOWRA_BRIDGE_STATE', 'FLOWRA_BRIDGE_LOG')
    $oldValues = @{}
    foreach ($name in $names) {
        $oldValues[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    }
    $quotedScript = '"' + $ScriptPath.Replace('"', '\"') + '"'
    $arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File $quotedScript -Bridge"
    try {
        [Environment]::SetEnvironmentVariable('FLOWRA_BRIDGE_PROXY', $Proxy, 'Process')
        [Environment]::SetEnvironmentVariable('FLOWRA_BRIDGE_STATE', $StatePath, 'Process')
        [Environment]::SetEnvironmentVariable('FLOWRA_BRIDGE_LOG', $LogPath, 'Process')
        $process = Start-Process -FilePath $powerShellExe -ArgumentList $arguments -WindowStyle Hidden -PassThru
        return $process
    } finally {
        foreach ($name in $names) {
            [Environment]::SetEnvironmentVariable($name, $oldValues[$name], 'Process')
        }
    }
}

function Wait-NewBridge {
    param([System.Diagnostics.Process]$Process, [string]$StatePath, [string]$ProxyHash, [string]$LogPath)

    $startedTicks = Get-ProcessStartTicks -ProcessId $Process.Id
    $deadline = (Get-Date).AddSeconds(30)
    try {
        while ((Get-Date) -lt $deadline) {
            if ($Process.HasExited) {
                throw "Мост завершился с кодом $($Process.ExitCode) (см. $LogPath)"
            }
            $state = Read-BridgeState -Path $StatePath
            if (($null -ne $state) -and ($state.Pid -eq $Process.Id) -and ($state.Hash -eq $ProxyHash)) {
                $startOk = $false
                if ($null -eq $startedTicks) {
                    $startOk = $true
                } else {
                    $diff = [long]$state.Start - [long]$startedTicks
                    if ($diff -lt 0) { $diff = -$diff }
                    $startOk = ($diff -le 20000000)
                }
                if ($startOk -and (Test-TcpPort -Port $state.Port)) { return $state }
            }
            Start-Sleep -Milliseconds 100
        }
        throw "Мост не запустился за 30 с (см. $LogPath)"
    } catch {
        try {
            if (-not $Process.HasExited) {
                Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
            }
        } catch { }
        throw
    }
}

function Update-ProfilePreferences {
    param([string]$Path)

    $changed = $false
    $prefs = $null
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        try {
            $text = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
        } catch {
            throw "Не удалось прочитать $Path"
        }
        if (-not [string]::IsNullOrWhiteSpace($text)) {
            try {
                $prefs = $text | ConvertFrom-Json
            } catch {
                throw "Не удалось разобрать $Path как JSON"
            }
            if ($prefs -isnot [System.Management.Automation.PSCustomObject]) {
                throw "Файл $Path не содержит JSON-объект"
            }
        }
    }
    if ($null -eq $prefs) {
        $prefs = [pscustomobject]@{}
        $changed = $true
    }

    $intlProp = $prefs.PSObject.Properties['intl']
    if (($null -eq $intlProp) -or ($intlProp.Value -isnot [System.Management.Automation.PSCustomObject])) {
        $intl = [pscustomobject]@{}
        $null = $prefs | Add-Member -NotePropertyName 'intl' -NotePropertyValue $intl -Force
        $changed = $true
    } else {
        $intl = $intlProp.Value
    }

    $languages = New-Object 'System.Collections.Generic.List[string]'
    $rawLanguages = $intl.accept_languages
    if (($rawLanguages -is [string]) -and ($rawLanguages.Length -gt 0)) {
        foreach ($part in $rawLanguages.Split(',')) {
            $trimmed = $part.Trim()
            if ($trimmed.Length -gt 0) { $languages.Add($trimmed) }
        }
    } else {
        $languages.Add('en-US')
        $languages.Add('en')
    }
    foreach ($code in @('en-US', 'en', 'ru-RU', 'ru')) {
        if (-not $languages.Contains($code)) { $languages.Add($code) }
    }
    $acceptLanguages = $languages -join ','
    if ((-not ($rawLanguages -is [string])) -or ($rawLanguages -ne $acceptLanguages)) {
        $changed = $true
    }
    $null = $intl | Add-Member -NotePropertyName 'accept_languages' -NotePropertyValue $acceptLanguages -Force

    $spellProp = $prefs.PSObject.Properties['spellcheck']
    if (($null -eq $spellProp) -or ($spellProp.Value -isnot [System.Management.Automation.PSCustomObject])) {
        $spell = [pscustomobject]@{}
        $null = $prefs | Add-Member -NotePropertyName 'spellcheck' -NotePropertyValue $spell -Force
        $changed = $true
    } else {
        $spell = $spellProp.Value
    }

    $dictionaries = New-Object 'System.Collections.Generic.List[string]'
    $rawDictionaries = $spell.dictionaries
    $rawIsList = ($null -ne $rawDictionaries) -and ($rawDictionaries -isnot [string]) -and ($rawDictionaries -is [System.Collections.IList])
    if ($rawIsList) {
        foreach ($item in $rawDictionaries) {
            if ($null -eq $item) { continue }
            $dictionaries.Add([string]$item)
        }
    }
    foreach ($dictionary in @('en-US', 'ru')) {
        if (-not $dictionaries.Contains($dictionary)) {
            $dictionaries.Add($dictionary)
            $changed = $true
        }
    }
    if (-not $rawIsList) { $changed = $true }
    $null = $spell | Add-Member -NotePropertyName 'dictionaries' -NotePropertyValue ([string[]]$dictionaries.ToArray()) -Force

    if (-not $changed) { return }

    $json = ConvertTo-Json -InputObject $prefs -Depth 100 -Compress
    $tmp = "$Path.tmp"
    $utf8 = New-Object System.Text.UTF8Encoding -ArgumentList $false
    [System.IO.File]::WriteAllText($tmp, $json, $utf8)
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        try {
            [System.IO.File]::Replace($tmp, $Path, $null)
        } catch {
            [System.IO.File]::Copy($tmp, $Path, $true)
            [System.IO.File]::Delete($tmp)
        }
    } else {
        [System.IO.File]::Move($tmp, $Path)
    }
}

function ConvertTo-NativeArgument {
    param([string]$Value)

    if (($Value.Length -eq 0) -or ($Value -match '[\s"]')) {
        $escaped = [regex]::Replace($Value, '(\\*)"', '$1$1\"')
        $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
        return '"' + $escaped + '"'
    }
    return $Value
}

function Invoke-BridgeMode {
    $logPath = [Environment]::GetEnvironmentVariable('FLOWRA_BRIDGE_LOG', 'Process')
    try {
        $proxyRaw = [Environment]::GetEnvironmentVariable('FLOWRA_BRIDGE_PROXY', 'Process')
        if ([string]::IsNullOrEmpty($proxyRaw)) { throw 'Переменная FLOWRA_BRIDGE_PROXY не задана' }
        $statePath = [Environment]::GetEnvironmentVariable('FLOWRA_BRIDGE_STATE', 'Process')
        if ([string]::IsNullOrEmpty($statePath)) { throw 'Переменная FLOWRA_BRIDGE_STATE не задана' }

        $uri = $null
        if (-not [System.Uri]::TryCreate($proxyRaw, [System.UriKind]::Absolute, [ref]$uri)) {
            throw 'Некорректный SOCKS_PROXY (ожидается socks5:// или socks5h://)'
        }
        if (($uri.Scheme -ne 'socks5') -and ($uri.Scheme -ne 'socks5h')) {
            throw 'Некорректный SOCKS_PROXY (ожидается socks5:// или socks5h://)'
        }

        $socksHost = $uri.DnsSafeHost
        if ([string]::IsNullOrEmpty($socksHost)) { $socksHost = $uri.Host.Trim([char[]]@('[', ']')) }
        if ([string]::IsNullOrEmpty($socksHost)) { throw 'В SOCKS_PROXY не указан хост' }
        $socksPort = $uri.Port
        if ($socksPort -le 0) { $socksPort = 1080 }

        $user = ''
        $pass = ''
        $userInfo = $uri.UserInfo
        if (-not [string]::IsNullOrEmpty($userInfo)) {
            $colon = $userInfo.IndexOf(':')
            if ($colon -ge 0) {
                $user = $userInfo.Substring(0, $colon)
                $pass = $userInfo.Substring($colon + 1)
            } else {
                $user = $userInfo
            }
            $user = [System.Uri]::UnescapeDataString($user)
            $pass = [System.Uri]::UnescapeDataString($pass)
        }

        $hash = Get-StringSha256 -Value $proxyRaw
        $startTicks = Get-ProcessStartTicks -ProcessId $PID
        if ($null -eq $startTicks) { throw 'Не удалось определить время запуска процесса моста' }

        if ($null -eq ('FlowRaChromium.HttpSocksBridge' -as [type])) {
            $null = Add-Type -TypeDefinition $script:HttpSocksBridgeSource -Language CSharp
        }
        $bridge = New-Object -TypeName 'FlowRaChromium.HttpSocksBridge' -ArgumentList $socksHost, ([int]$socksPort), $user, $pass
        $bridge.Start()
        $listenPort = $bridge.Port
        $record = "$PID`t$listenPort`t$hash`t$startTicks"
        Write-BridgeState -Path $statePath -Record $record

        while ($true) {
            Start-Sleep -Seconds 1
            try {
                $current = [System.IO.File]::ReadAllText($statePath, [System.Text.Encoding]::UTF8).Trim()
            } catch {
                break
            }
            if ($current -ne $record) { break }
        }
        return 0
    } catch {
        if (-not [string]::IsNullOrEmpty($logPath)) {
            try {
                $message = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + ' ' + $_.Exception.Message + [Environment]::NewLine
                [System.IO.File]::AppendAllText($logPath, $message, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
            } catch { }
        }
        return 1
    }
}

$script:HttpSocksBridgeSource = @'
using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace FlowRaChromium
{
    // Локальный HTTP->SOCKS5 мост: принимает HTTP-прокси-запросы Chromium
    // и туннелирует их через SOCKS5 с необязательной аутентификацией по логину и паролю.
    public sealed class HttpSocksBridge : IDisposable
    {
        private readonly string _socksHost;
        private readonly int _socksPort;
        private readonly string _socksUser;
        private readonly string _socksPass;
        private readonly TcpListener _listener;
        private readonly CancellationTokenSource _cts;
        private bool _started;

        public HttpSocksBridge(string host, int port, string user, string pass)
        {
            _socksHost = host;
            _socksPort = port;
            _socksUser = user ?? "";
            _socksPass = pass ?? "";
            _listener = new TcpListener(IPAddress.Loopback, 0);
            _cts = new CancellationTokenSource();
        }

        public int Port
        {
            get { return ((IPEndPoint)_listener.LocalEndpoint).Port; }
        }

        public void Start()
        {
            if (_started) { return; }
            _listener.Start();
            _started = true;
            Thread thread = new Thread(AcceptLoop);
            thread.IsBackground = true;
            thread.Start();
        }

        private void AcceptLoop()
        {
            while (!_cts.IsCancellationRequested)
            {
                TcpClient client;
                try
                {
                    client = _listener.AcceptTcpClient();
                }
                catch (ObjectDisposedException)
                {
                    break;
                }
                catch (SocketException)
                {
                    if (_cts.IsCancellationRequested) { break; }
                    continue;
                }
                TcpClient accepted = client;
                Task.Run((Func<Task>)(() => HandleClientAsync(accepted)));
            }
        }

        private async Task HandleClientAsync(TcpClient client)
        {
            try
            {
                using (client)
                {
                    client.NoDelay = true;
                    using (NetworkStream clientStream = client.GetStream())
                    {
                        HttpHead head = await ReadHeaderAsync(clientStream).ConfigureAwait(false);
                        if (head == null) { return; }
                        string[] lines = head.Header.Split(new string[] { "\r\n" }, StringSplitOptions.None);
                        if (lines.Length == 0) { return; }
                        string[] parts = lines[0].Split(new char[] { ' ' }, 3);
                        if (parts.Length != 3) { return; }
                        string method = parts[0].ToUpperInvariant();
                        string target = parts[1];
                        string protocol = parts[2];

                        TcpClient upstream = null;
                        bool responded = false;
                        bool badGateway = false;
                        try
                        {
                            NetworkStream upstreamStream = null;
                            if (method == "CONNECT")
                            {
                                string host;
                                int port;
                                ParseHostPort(target, out host, out port);
                                upstream = await OpenSocksAsync(host, port).ConfigureAwait(false);
                                upstreamStream = upstream.GetStream();
                                await SendAllAsync(clientStream, Encoding.ASCII.GetBytes("HTTP/1.1 200 Connection Established\r\n\r\n")).ConfigureAwait(false);
                                responded = true;
                                if (head.Extra.Length > 0)
                                {
                                    await SendAllAsync(upstreamStream, head.Extra).ConfigureAwait(false);
                                }
                            }
                            else
                            {
                                Uri requestUri;
                                if (!Uri.TryCreate(target, UriKind.Absolute, out requestUri)) { return; }
                                string host = requestUri.DnsSafeHost;
                                int port = requestUri.Port;
                                if (port <= 0)
                                {
                                    bool secure = (requestUri.Scheme == "https") || (requestUri.Scheme == "wss");
                                    port = secure ? 443 : 80;
                                }
                                string path = requestUri.PathAndQuery;
                                if (string.IsNullOrEmpty(path)) { path = "/"; }
                                upstream = await OpenSocksAsync(host, port).ConfigureAwait(false);
                                upstreamStream = upstream.GetStream();
                                StringBuilder builder = new StringBuilder();
                                builder.Append(method).Append(' ').Append(path).Append(' ').Append(protocol).Append("\r\n");
                                for (int i = 1; i < lines.Length; i++)
                                {
                                    string line = lines[i];
                                    if (line.Length == 0) { continue; }
                                    string lower = line.ToLowerInvariant();
                                    if (lower.StartsWith("proxy-connection:") || lower.StartsWith("connection:")) { continue; }
                                    builder.Append(line).Append("\r\n");
                                }
                                builder.Append("Connection: close\r\n\r\n");
                                await SendAllAsync(upstreamStream, Encoding.GetEncoding(28591).GetBytes(builder.ToString())).ConfigureAwait(false);
                                if (head.Extra.Length > 0)
                                {
                                    await SendAllAsync(upstreamStream, head.Extra).ConfigureAwait(false);
                                }
                            }

                            Task toUpstream = PumpAsync(clientStream, upstreamStream);
                            Task toClient = PumpAsync(upstreamStream, clientStream);
                            await Task.WhenAny(toUpstream, toClient).ConfigureAwait(false);
                        }
                        catch (Exception)
                        {
                            badGateway = !responded;
                        }
                        finally
                        {
                            if (upstream != null) { upstream.Close(); }
                        }
                        if (badGateway)
                        {
                            try
                            {
                                await SendAllAsync(clientStream, Encoding.ASCII.GetBytes("HTTP/1.1 502 Bad Gateway\r\n\r\n")).ConfigureAwait(false);
                            }
                            catch (Exception) { }
                        }
                    }
                }
            }
            catch (Exception) { }
        }

        private async Task<TcpClient> OpenSocksAsync(string host, int port)
        {
            TcpClient client = new TcpClient();
            try
            {
                Task connectTask = client.ConnectAsync(_socksHost, _socksPort);
                Task completed = await Task.WhenAny(connectTask, Task.Delay(15000)).ConfigureAwait(false);
                if (completed != connectTask)
                {
                    Observe(connectTask);
                    throw new IOException("SOCKS5 connect timeout");
                }
                await connectTask.ConfigureAwait(false);

                NetworkStream stream = client.GetStream();
                bool hasAuth = (_socksUser.Length > 0) || (_socksPass.Length > 0);
                await SendAllAsync(stream, hasAuth ? new byte[] { 5, 2, 0, 2 } : new byte[] { 5, 1, 0 }).ConfigureAwait(false);
                byte[] methodReply = await ReadExactlyAsync(stream, 2).ConfigureAwait(false);
                if (methodReply[0] != 5) { throw new IOException("Invalid SOCKS5 version"); }
                byte method = methodReply[1];
                if ((method == 2) && hasAuth)
                {
                    byte[] userBytes = Encoding.UTF8.GetBytes(_socksUser);
                    byte[] passBytes = Encoding.UTF8.GetBytes(_socksPass);
                    if ((userBytes.Length > 255) || (passBytes.Length > 255))
                    {
                        throw new IOException("SOCKS5 credentials too long");
                    }
                    byte[] auth = new byte[3 + userBytes.Length + passBytes.Length];
                    auth[0] = 1;
                    auth[1] = (byte)userBytes.Length;
                    Buffer.BlockCopy(userBytes, 0, auth, 2, userBytes.Length);
                    auth[2 + userBytes.Length] = (byte)passBytes.Length;
                    Buffer.BlockCopy(passBytes, 0, auth, 3 + userBytes.Length, passBytes.Length);
                    await SendAllAsync(stream, auth).ConfigureAwait(false);
                    byte[] authReply = await ReadExactlyAsync(stream, 2).ConfigureAwait(false);
                    if (authReply[1] != 0) { throw new IOException("SOCKS5 authentication failed"); }
                }
                else if (method != 0)
                {
                    throw new IOException("SOCKS5 method rejected: " + method);
                }

                byte[] addressBytes;
                IPAddress ipAddress;
                if (IPAddress.TryParse(host, out ipAddress))
                {
                    byte[] raw = ipAddress.GetAddressBytes();
                    addressBytes = new byte[1 + raw.Length];
                    addressBytes[0] = (ipAddress.AddressFamily == AddressFamily.InterNetwork) ? (byte)1 : (byte)4;
                    Buffer.BlockCopy(raw, 0, addressBytes, 1, raw.Length);
                }
                else
                {
                    byte[] hostBytes = Encoding.UTF8.GetBytes(host);
                    if (hostBytes.Length > 255) { throw new IOException("SOCKS5 host name too long"); }
                    addressBytes = new byte[2 + hostBytes.Length];
                    addressBytes[0] = 3;
                    addressBytes[1] = (byte)hostBytes.Length;
                    Buffer.BlockCopy(hostBytes, 0, addressBytes, 2, hostBytes.Length);
                }
                byte[] request = new byte[3 + addressBytes.Length + 2];
                request[0] = 5;
                request[1] = 1;
                request[2] = 0;
                Buffer.BlockCopy(addressBytes, 0, request, 3, addressBytes.Length);
                request[3 + addressBytes.Length] = (byte)((port >> 8) & 0xFF);
                request[4 + addressBytes.Length] = (byte)(port & 0xFF);
                await SendAllAsync(stream, request).ConfigureAwait(false);

                byte[] replyHeader = await ReadExactlyAsync(stream, 4).ConfigureAwait(false);
                if (replyHeader[0] != 5) { throw new IOException("Invalid SOCKS5 version"); }
                if (replyHeader[1] != 0) { throw new IOException("SOCKS5 connect failed: " + replyHeader[1]); }
                byte addressType = replyHeader[3];
                if (addressType == 1)
                {
                    await ReadExactlyAsync(stream, 6).ConfigureAwait(false);
                }
                else if (addressType == 4)
                {
                    await ReadExactlyAsync(stream, 18).ConfigureAwait(false);
                }
                else if (addressType == 3)
                {
                    byte[] length = await ReadExactlyAsync(stream, 1).ConfigureAwait(false);
                    await ReadExactlyAsync(stream, length[0] + 2).ConfigureAwait(false);
                }
                else
                {
                    throw new IOException("Unsupported SOCKS5 ATYP: " + addressType);
                }
                return client;
            }
            catch (Exception)
            {
                try { client.Close(); } catch (Exception) { }
                throw;
            }
        }

        private static async Task<HttpHead> ReadHeaderAsync(NetworkStream stream)
        {
            byte[] buffer = new byte[8192];
            MemoryStream memory = new MemoryStream();
            while (true)
            {
                Task<int> readTask = stream.ReadAsync(buffer, 0, buffer.Length);
                Task completed = await Task.WhenAny(readTask, Task.Delay(15000)).ConfigureAwait(false);
                if (completed != readTask)
                {
                    Observe(readTask);
                    return null;
                }
                int count = await readTask.ConfigureAwait(false);
                if (count <= 0) { return null; }
                memory.Write(buffer, 0, count);
                if (memory.Length > 131072) { return null; }
                byte[] all = memory.ToArray();
                int index = IndexOfHeaderEnd(all);
                if (index >= 0)
                {
                    HttpHead head = new HttpHead();
                    head.Header = Encoding.GetEncoding(28591).GetString(all, 0, index);
                    head.Extra = new byte[all.Length - index - 4];
                    Buffer.BlockCopy(all, index + 4, head.Extra, 0, head.Extra.Length);
                    return head;
                }
            }
        }

        private static int IndexOfHeaderEnd(byte[] data)
        {
            for (int i = 0; (i + 3) < data.Length; i++)
            {
                if ((data[i] == 13) && (data[i + 1] == 10) && (data[i + 2] == 13) && (data[i + 3] == 10))
                {
                    return i;
                }
            }
            return -1;
        }

        private static async Task<byte[]> ReadExactlyAsync(NetworkStream stream, int count)
        {
            byte[] result = new byte[count];
            int offset = 0;
            while (offset < count)
            {
                Task<int> readTask = stream.ReadAsync(result, offset, count - offset);
                Task completed = await Task.WhenAny(readTask, Task.Delay(15000)).ConfigureAwait(false);
                if (completed != readTask)
                {
                    Observe(readTask);
                    throw new IOException("SOCKS5 response timeout");
                }
                int read = await readTask.ConfigureAwait(false);
                if (read <= 0) { throw new IOException("SOCKS5 connection closed"); }
                offset += read;
            }
            return result;
        }

        private static async Task SendAllAsync(NetworkStream stream, byte[] data)
        {
            await stream.WriteAsync(data, 0, data.Length).ConfigureAwait(false);
            await stream.FlushAsync().ConfigureAwait(false);
        }

        private static async Task PumpAsync(NetworkStream source, NetworkStream destination)
        {
            byte[] buffer = new byte[65536];
            try
            {
                while (true)
                {
                    int count = await source.ReadAsync(buffer, 0, buffer.Length).ConfigureAwait(false);
                    if (count <= 0) { break; }
                    await destination.WriteAsync(buffer, 0, count).ConfigureAwait(false);
                }
            }
            catch (Exception) { }
            finally
            {
                try { destination.Close(); } catch (Exception) { }
            }
        }

        private static void ParseHostPort(string target, out string host, out int port)
        {
            host = target;
            port = 443;
            if (string.IsNullOrEmpty(target)) { throw new IOException("Empty CONNECT target"); }
            if (target[0] == '[')
            {
                int end = target.IndexOf(']');
                if (end <= 0) { throw new IOException("Invalid CONNECT target"); }
                host = target.Substring(1, end - 1);
                if (((end + 1) < target.Length) && (target[end + 1] == ':'))
                {
                    if (!int.TryParse(target.Substring(end + 2), out port)) { throw new IOException("Invalid CONNECT port"); }
                }
            }
            else
            {
                int colon = target.LastIndexOf(':');
                if (colon > 0)
                {
                    host = target.Substring(0, colon);
                    if (!int.TryParse(target.Substring(colon + 1), out port)) { throw new IOException("Invalid CONNECT port"); }
                }
            }
            if ((port < 1) || (port > 65535)) { throw new IOException("Invalid CONNECT port"); }
        }

        private static void Observe(Task task)
        {
            if (task == null) { return; }
            task.ContinueWith(delegate(Task t) { GC.KeepAlive(t.Exception); }, TaskContinuationOptions.OnlyOnFaulted);
        }

        public void Dispose()
        {
            try { _cts.Cancel(); } catch (Exception) { }
            try { _listener.Stop(); } catch (Exception) { }
            _cts.Dispose();
        }

        private sealed class HttpHead
        {
            public string Header;
            public byte[] Extra;
        }
    }
}
'@

if (($args.Count -gt 0) -and ([string]$args[0] -eq '-Bridge')) {
    exit (Invoke-BridgeMode)
}

$scriptDir = $PSScriptRoot
$localAppData = [Environment]::GetFolderPath('LocalApplicationData')
if ([string]::IsNullOrEmpty($localAppData)) { $localAppData = $env:LOCALAPPDATA }
$profileDir = [System.IO.Path]::GetFullPath((Join-Path $localAppData 'chromium-mas'))

$sid = 'user'
try {
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
    if (($null -ne $identity) -and ($null -ne $identity.User)) { $sid = $identity.User.Value }
} catch { }

$runtimeDir = Join-Path ([System.IO.Path]::GetTempPath()) 'flowra-chromium-mas'
$statePath = Join-Path $runtimeDir "bridge-$sid.state"
$logPath = Join-Path $runtimeDir "bridge-$sid.log"
$mutexName = "Local\flowra-chromium-mas-bridge-$sid"

$bridgeRecord = ''
$exitCode = 0
try {
    $proxy = Get-SocksProxy -ScriptDir $scriptDir
    if ([string]::IsNullOrEmpty($proxy)) {
        $example = Join-Path $scriptDir 'proxy.env.example'
        $target = Join-Path $scriptDir 'proxy.env'
        throw "SOCKS_PROXY не задан: скопируйте $example в $target и укажите прокси"
    }
    Assert-SocksProxy -Proxy $proxy
    $chromiumPath = Find-Chromium -ScriptDir $scriptDir
    $proxyHash = Get-StringSha256 -Value $proxy

    New-Item -ItemType Directory -Path $runtimeDir -Force | Out-Null

    $mutex = Enter-BridgeMutex -Name $mutexName
    try {
        if (-not (Test-ProfileRunning -ProfileDir $profileDir)) {
            foreach ($lockName in @('SingletonLock', 'SingletonSocket', 'SingletonCookie')) {
                Remove-Item -LiteralPath (Join-Path $profileDir $lockName) -Force -ErrorAction SilentlyContinue
            }
            $defaultDir = Join-Path $profileDir 'Default'
            New-Item -ItemType Directory -Path $defaultDir -Force | Out-Null
            try {
                Update-ProfilePreferences -Path (Join-Path $defaultDir 'Preferences')
            } catch {
                [Console]::Error.WriteLine("Предупреждение: не удалось обновить Preferences: $($_.Exception.Message)")
            }
        }

        $bridge = Test-BridgeReuse -StatePath $statePath -ProxyHash $proxyHash
        if ($null -eq $bridge) {
            $process = Start-BridgeProcess -Proxy $proxy -StatePath $statePath -LogPath $logPath -ScriptPath $PSCommandPath
            $bridge = Wait-NewBridge -Process $process -StatePath $statePath -ProxyHash $proxyHash -LogPath $logPath
        }
        $bridgePort = $bridge.Port
        $bridgeRecord = $bridge.Raw
    } finally {
        Exit-BridgeMutex -Mutex $mutex
        $mutex = $null
    }

    $chromiumArgs = @(
        "--user-data-dir=$profileDir",
        '--lang=en-US',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        "--proxy-server=http://127.0.0.1:$bridgePort",
        '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
        '--no-first-run',
        '--no-default-browser-check'
    )
    if ($args.Count -gt 0) { $chromiumArgs += $args }
    $argumentLine = ($chromiumArgs | ForEach-Object { ConvertTo-NativeArgument -Value ([string]$_) }) -join ' '

    $oldTz = [Environment]::GetEnvironmentVariable('TZ', 'Process')
    try {
        [Environment]::SetEnvironmentVariable('TZ', $null, 'Process')
        $chromiumProcess = Start-Process -FilePath $chromiumPath -ArgumentList $argumentLine -PassThru
    } finally {
        [Environment]::SetEnvironmentVariable('TZ', $oldTz, 'Process')
    }
    if ($null -eq $chromiumProcess) { throw 'Не удалось запустить Chromium' }
    $chromiumProcess.WaitForExit()
    $exitCode = $chromiumProcess.ExitCode
} catch {
    [Console]::Error.WriteLine("Ошибка: $($_.Exception.Message)")
    $exitCode = 1
} finally {
    if (-not [string]::IsNullOrEmpty($bridgeRecord)) {
        try {
            $cleanupMutex = Enter-BridgeMutex -Name $mutexName
            try {
                if (-not (Test-ProfileRunning -ProfileDir $profileDir)) {
                    $currentRecord = ''
                    if (Test-Path -LiteralPath $statePath -PathType Leaf) {
                        try { $currentRecord = [System.IO.File]::ReadAllText($statePath, [System.Text.Encoding]::UTF8).Trim() } catch { $currentRecord = '' }
                    }
                    if ($currentRecord -eq $bridgeRecord) {
                        Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
                    }
                }
            } finally {
                Exit-BridgeMutex -Mutex $cleanupMutex
            }
        } catch { }
    }
}
exit $exitCode
