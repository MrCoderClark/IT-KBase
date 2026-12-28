#requires -Version 5.1
<#
.SYNOPSIS
    TechBase control panel.
.DESCRIPTION
    Interactive menu plus command-line mode for managing the TechBase Windows
    services, tailing logs, opening the app, and running backups.

    Services managed (order: dependency-correct startup/shutdown):
      - TechBase-Backend
      - TechBase-Web
      - TechBase-Nginx   (front door on :80 — spec 25)
    Dependencies (health only - not restarted): postgresql-x64-19, Memurai.
    (The ingest + assistant-index + video pipelines run on Inngest — ADR
    0005, spec 23 — not as dedicated Windows services.)

.EXAMPLE
    techbase                       # interactive menu
    techbase status
    techbase start                 # all TechBase-* services
    techbase start web             # one service: TechBase-Web
    techbase stop  backend         # one service: TechBase-Backend
    techbase restart web           # one service: TechBase-Web
    techbase logs web
    techbase logs backend
    techbase open
    techbase backup
#>
param(
    [Parameter(Position = 0)]
    [ValidateSet('status','start','stop','restart','logs','open','backup','help','')]
    [string]$Action = '',

    [Parameter(Position = 1)]
    [string]$Target = ''
)

# -- config ---------------------------------------------------------------

# Listed in start order (backend first, nginx last). Stop order is derived by
# Invoke-ServiceAction's sort below so nginx closes the front door first.
$script:TechBaseServices = @(
    'TechBase-Backend',
    'TechBase-Web',
    'TechBase-Nginx'
)
$script:DependencyServices = @('postgresql-x64-19','Memurai')
$script:LogDir     = 'C:\TechBase\logs'
$script:BackupDir  = 'C:\TechBase\backups'
$script:WebUrl     = 'http://localhost'
$script:PgBin      = 'C:\Program Files\PostgreSQL\19\bin'
$script:PgDump     = Join-Path $PgBin 'pg_dump.exe'
$script:PgAdminExe = 'C:\Program Files\pgAdmin 4\runtime\pgAdmin4.exe'

# Logical name -> { Dir = <folder>; Out = <stdout file>; Err = <stderr file> }.
# Dir defaults to $script:LogDir when omitted; Out/Err default to
# "<stem>.out.log" / "<stem>.err.log".
$script:LogStems = @{
    'web'     = @{ }
    'backend' = @{ }
    'nginx'   = @{
        Dir = 'D:\Code\aw\it-kbase\infra\nginx\logs'
        Out = 'access.log'
        Err = 'error.log'
    }
}

# Short target -> full service name (used by start/stop/restart).
$script:ServiceAliases = @{
    'web'     = 'TechBase-Web'
    'backend' = 'TechBase-Backend'
    'nginx'   = 'TechBase-Nginx'
}

# -- helpers --------------------------------------------------------------

function Test-IsAdmin {
    $p = [Security.Principal.WindowsPrincipal]::new(
        [Security.Principal.WindowsIdentity]::GetCurrent())
    $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Assert-Admin {
    if (-not (Test-IsAdmin)) {
        Write-Host ''
        Write-Host 'This action changes Windows services and needs admin rights.' -ForegroundColor Red
        Write-Host 'Re-launch techbase.cmd from an elevated PowerShell or right-click -> Run as administrator.' -ForegroundColor Red
        Write-Host ''
        return $false
    }
    return $true
}

function Resolve-ServiceTarget {
    <#
    Resolve a user-supplied target to a single TechBase service name.
    Accepts short aliases (web, backend) or a full service name
    (case-insensitive match against $script:TechBaseServices). Returns
    $null on an unknown target and prints the available options.
    #>
    param([string]$Name)

    if (-not $Name) { return $null }
    $key = $Name.Trim().ToLowerInvariant()

    if ($script:ServiceAliases.ContainsKey($key)) {
        return $script:ServiceAliases[$key]
    }
    foreach ($svc in $script:TechBaseServices) {
        if ($svc.ToLowerInvariant() -eq $key) { return $svc }
    }

    $aliases = ($script:ServiceAliases.Keys | Sort-Object) -join ', '
    Write-Host "Unknown service target '$Name'." -ForegroundColor Red
    Write-Host "Options: $aliases" -ForegroundColor DarkGray
    return $null
}

function Get-TechBaseStatus {
    foreach ($name in ($script:DependencyServices + $script:TechBaseServices)) {
        $svc = Get-Service -Name $name -ErrorAction SilentlyContinue
        [pscustomobject]@{
            Name   = $name
            Status = if ($svc) { $svc.Status } else { 'Missing' }
            Kind   = if ($script:DependencyServices -contains $name) { 'dependency' } else { 'techbase' }
        }
    }
}

function Write-StatusTable {
    $rows = Get-TechBaseStatus
    $widest = ($rows.Name | Measure-Object -Property Length -Maximum).Maximum
    Write-Host ''
    foreach ($r in $rows) {
        $dot, $color = switch ($r.Status) {
            'Running' { '*', 'Green' }
            'Stopped' { 'x', 'Red' }
            'Missing' { '?', 'Yellow' }
            default   { '-', 'Yellow' }
        }
        $pad    = $widest - $r.Name.Length
        $prefix = if ($r.Kind -eq 'dependency') { '  [dep]  ' } else { '  [app]  ' }
        Write-Host ('{0}{1}{2}  ' -f $prefix, $r.Name, (' ' * $pad)) -NoNewline
        Write-Host ('{0} {1}' -f $dot, $r.Status) -ForegroundColor $color
    }
    Write-Host ''
}

function Invoke-ServiceAction {
    param(
        [ValidateSet('Start','Stop','Restart')] [string]$Action,
        [string[]]$Names
    )
    if (-not (Assert-Admin)) { return }

    switch ($Action) {
        'Start' {
            foreach ($n in $Names) {
                Write-Host "Starting $n ..." -NoNewline
                try   { Start-Service -Name $n -ErrorAction Stop; Write-Host ' ok' -ForegroundColor Green }
                catch { Write-Host (' FAILED: ' + $_.Exception.Message) -ForegroundColor Red }
            }
        }
        'Stop' {
            # Reverse of start order: nginx (front door) first, then web, then
            # backend so in-flight requests finish before their dependency goes.
            $ordered = $Names | Sort-Object {
                switch ($_) {
                    'TechBase-Nginx'   { 0 }
                    'TechBase-Web'     { 1 }
                    'TechBase-Backend' { 2 }
                    default            { 1 }
                }
            }
            foreach ($n in $ordered) {
                Write-Host "Stopping $n ..." -NoNewline
                try   { Stop-Service -Name $n -Force -ErrorAction Stop; Write-Host ' ok' -ForegroundColor Green }
                catch { Write-Host (' FAILED: ' + $_.Exception.Message) -ForegroundColor Red }
            }
        }
        'Restart' {
            Invoke-ServiceAction -Action Stop  -Names $Names
            Start-Sleep -Milliseconds 800
            Invoke-ServiceAction -Action Start -Names $Names
        }
    }
    Write-Host ''
    Write-StatusTable
}

function Show-LogTail {
    param([string]$Logical)
    if (-not $script:LogStems.ContainsKey($Logical)) {
        $opts = ($script:LogStems.Keys | Sort-Object) -join ', '
        Write-Host "Unknown log target '$Logical'. Options: $opts" -ForegroundColor Red
        return
    }
    $cfg = $script:LogStems[$Logical]
    $dir = if ($cfg.Dir) { $cfg.Dir } else { $script:LogDir }
    $outName = if ($cfg.Out) { $cfg.Out } else { "$Logical.out.log" }
    $errName = if ($cfg.Err) { $cfg.Err } else { "$Logical.err.log" }
    $out = Join-Path $dir $outName
    $err = Join-Path $dir $errName

    Write-Host ''
    Write-Host "Tailing $Logical (Ctrl+C to stop)" -ForegroundColor Cyan
    Write-Host "  out: $out"
    Write-Host "  err: $err"
    Write-Host ''

    # Last 30 lines of both, then follow stderr (where crashes usually show up).
    if (Test-Path $out) {
        Write-Host '--- recent stdout ---' -ForegroundColor DarkGray
        Get-Content $out -Tail 30
    }
    if (Test-Path $err) {
        Write-Host '--- recent stderr ---' -ForegroundColor DarkGray
        Get-Content $err -Tail 30
    }
    if (Test-Path $err) {
        Write-Host ''
        Write-Host '--- following stderr ---' -ForegroundColor DarkGray
        Get-Content $err -Wait
    }
}

function Open-WebApp {
    Start-Process $script:WebUrl
    Write-Host "Opened $script:WebUrl" -ForegroundColor Green
}

function Open-PgAdmin {
    if (Test-Path $script:PgAdminExe) {
        Start-Process $script:PgAdminExe
        Write-Host 'pgAdmin launched.' -ForegroundColor Green
    } else {
        Write-Host "pgAdmin not found at $script:PgAdminExe" -ForegroundColor Red
    }
}

function Invoke-Backup {
    if (-not (Test-Path $script:BackupDir)) {
        New-Item -ItemType Directory -Path $script:BackupDir -Force | Out-Null
    }
    if (-not (Test-Path $script:PgDump)) {
        Write-Host "pg_dump not found at $script:PgDump" -ForegroundColor Red
        return
    }

    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $out   = Join-Path $script:BackupDir "aw_it_kbase-$stamp.dump"

    $secure = Read-Host 'Local postgres superuser password' -AsSecureString
    $env:PGPASSWORD = [System.Net.NetworkCredential]::new('', $secure).Password
    try {
        Write-Host ''
        Write-Host "Dumping to $out ..." -ForegroundColor Cyan
        & $script:PgDump -h localhost -p 5433 -U postgres `
            --format=custom --no-owner --no-acl --file=$out aw_it_kbase
        if ($LASTEXITCODE -eq 0) {
            $size = (Get-Item $out).Length
            Write-Host ("Backup OK  ({0:N0} bytes)" -f $size) -ForegroundColor Green

            # Prune backups older than 14 days.
            $cutoff = (Get-Date).AddDays(-14)
            Get-ChildItem $script:BackupDir -Filter 'aw_it_kbase-*.dump' |
                Where-Object { $_.LastWriteTime -lt $cutoff } |
                ForEach-Object { Remove-Item $_.FullName; Write-Host "Pruned $($_.Name)" -ForegroundColor DarkGray }
        } else {
            Write-Host "pg_dump exit $LASTEXITCODE" -ForegroundColor Red
        }
    } finally {
        $env:PGPASSWORD = $null
    }
}

function Show-DiskUsage {
    Write-Host ''
    Write-Host '--- disk usage ---' -ForegroundColor Cyan
    foreach ($dir in @($script:LogDir, $script:BackupDir)) {
        if (Test-Path $dir) {
            $size = (Get-ChildItem $dir -Recurse -ErrorAction SilentlyContinue |
                     Measure-Object -Property Length -Sum).Sum
            Write-Host ("{0,-24} {1,12:N0} bytes" -f $dir, [int64]$size)
        } else {
            Write-Host ("{0,-24} (missing)" -f $dir)
        }
    }

    if (Test-Path $script:PgDump) {
        $psql = Join-Path $script:PgBin 'psql.exe'
        $secure = Read-Host 'Local postgres password (for DB size query, blank to skip)' -AsSecureString
        $pw     = [System.Net.NetworkCredential]::new('', $secure).Password
        if ($pw) {
            $env:PGPASSWORD = $pw
            try {
                & $psql -h localhost -p 5433 -U postgres -d postgres -c `
                    "SELECT pg_size_pretty(pg_database_size('aw_it_kbase')) AS db_size;"
            } finally { $env:PGPASSWORD = $null }
        }
    }
    Write-Host ''
}

function Pick-Service {
    Write-Host ''
    for ($i = 0; $i -lt $script:TechBaseServices.Count; $i++) {
        Write-Host ('  {0}. {1}' -f ($i + 1), $script:TechBaseServices[$i])
    }
    $choice = Read-Host 'Pick a service (number) or 0 to cancel'
    if ($choice -match '^\d+$' -and [int]$choice -ge 1 -and [int]$choice -le $script:TechBaseServices.Count) {
        return $script:TechBaseServices[[int]$choice - 1]
    }
    return $null
}

function Show-Menu {
    while ($true) {
        Clear-Host
        Write-Host '============================================================' -ForegroundColor DarkCyan
        Write-Host '  TechBase Control Panel' -ForegroundColor Cyan
        Write-Host ('  {0}   ({1})' -f $script:WebUrl, (Get-Date -Format 'HH:mm:ss')) -ForegroundColor DarkGray
        Write-Host '============================================================' -ForegroundColor DarkCyan
        Write-StatusTable

        Write-Host '  ALL SERVICES' -ForegroundColor White
        Write-Host '   1. Start all TechBase-* services'
        Write-Host '   2. Stop all TechBase-* services'
        Write-Host '   3. Restart all TechBase-* services'
        Write-Host '   4. Refresh status'
        Write-Host ''
        Write-Host '  INDIVIDUAL SERVICE' -ForegroundColor White
        Write-Host '   5. Start one service'
        Write-Host '   6. Stop one service'
        Write-Host '   7. Restart one service'
        Write-Host ''
        Write-Host '  LOGS' -ForegroundColor White
        Write-Host '   8. Tail Web log'
        Write-Host '   9. Tail Backend log'
        Write-Host '  10. Tail Nginx log'
        Write-Host ''
        Write-Host '  UTILITIES' -ForegroundColor White
        Write-Host '  11. Open web app in browser'
        Write-Host '  12. Launch pgAdmin'
        Write-Host '  13. Backup database now'
        Write-Host '  14. Show disk usage'
        Write-Host ''
        Write-Host '   0. Quit'
        Write-Host ''
        $choice = Read-Host 'Choice'

        switch ($choice) {
            '1' { Invoke-ServiceAction -Action Start   -Names $script:TechBaseServices }
            '2' { Invoke-ServiceAction -Action Stop    -Names $script:TechBaseServices }
            '3' { Invoke-ServiceAction -Action Restart -Names $script:TechBaseServices }
            '4' { }  # loop re-reads status
            '5' { $s = Pick-Service; if ($s) { Invoke-ServiceAction -Action Start   -Names @($s) } }
            '6' { $s = Pick-Service; if ($s) { Invoke-ServiceAction -Action Stop    -Names @($s) } }
            '7' { $s = Pick-Service; if ($s) { Invoke-ServiceAction -Action Restart -Names @($s) } }
            '8'  { Show-LogTail 'web' }
            '9'  { Show-LogTail 'backend' }
            '10' { Show-LogTail 'nginx' }
            '11' { Open-WebApp }
            '12' { Open-PgAdmin }
            '13' { Invoke-Backup }
            '14' { Show-DiskUsage }
            '0'  { return }
            default { Write-Host 'Unknown choice.' -ForegroundColor Yellow }
        }
        Write-Host ''
        Read-Host 'Press Enter to return to the menu'
    }
}

function Show-Help {
    @'
techbase - TechBase Control Panel

  techbase                            Interactive menu
  techbase status                     Print service status table and exit
  techbase start   [<target>]         Start all TechBase-* services, or one
  techbase stop    [<target>]         Stop  all TechBase-* services, or one
  techbase restart [<target>]         Restart all TechBase-* services, or one
  techbase logs    <target>           Tail a log
  techbase open                       Open the web UI in your default browser
  techbase backup                     pg_dump the local DB to C:\TechBase\backups
  techbase help                       This text

Targets (start / stop / restart / logs):
  web, backend, nginx
  (also full service names like TechBase-Web)

Examples:
  techbase stop backend               # just TechBase-Backend
  techbase restart web                # just TechBase-Web
  techbase restart nginx              # just TechBase-Nginx
  techbase start                      # all TechBase-* services

Service names on disk:
  TechBase-Backend, TechBase-Web, TechBase-Nginx
  (Ingest + assistant-index + video pipelines run on Inngest; see spec 23.)
  Dependencies (not managed, just shown): postgresql-x64-19, Memurai
'@ | Write-Host
}

# -- main -----------------------------------------------------------------

switch ($Action) {
    ''        { Show-Menu }
    'status'  { Write-StatusTable }
    'start'   {
        if ($Target) {
            $svc = Resolve-ServiceTarget $Target
            if ($svc) { Invoke-ServiceAction -Action Start -Names @($svc) }
        } else {
            Invoke-ServiceAction -Action Start -Names $script:TechBaseServices
        }
    }
    'stop'    {
        if ($Target) {
            $svc = Resolve-ServiceTarget $Target
            if ($svc) { Invoke-ServiceAction -Action Stop -Names @($svc) }
        } else {
            Invoke-ServiceAction -Action Stop -Names $script:TechBaseServices
        }
    }
    'restart' {
        if ($Target) {
            $svc = Resolve-ServiceTarget $Target
            if ($svc) { Invoke-ServiceAction -Action Restart -Names @($svc) }
        } else {
            Invoke-ServiceAction -Action Restart -Names $script:TechBaseServices
        }
    }
    'logs'    {
        if (-not $Target) {
            $opts = ($script:LogStems.Keys | Sort-Object) -join ', '
            Write-Host "Usage: techbase logs <$opts>" -ForegroundColor Red
            exit 1
        }
        Show-LogTail $Target
    }
    'open'    { Open-WebApp }
    'backup'  { Invoke-Backup }
    'help'    { Show-Help }
}
