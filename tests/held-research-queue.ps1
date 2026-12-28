param(
    [string]$PgBin = 'C:/code/_share/falco-db-test-runtime/pg17/pgsql/bin',
    [string]$PgModule = 'C:/code/_share/falco-db-test-runtime/node_modules/pg',
    [ValidateRange(1024, 65535)][int]$Port = 55439,
    [ValidateSet('held-research-queue.cjs','execution-guards.cjs','gate-check-sql.cjs','backup-manifest-sql.cjs','parcel-key-sql.cjs','partner-events-sql.cjs','today-feedback-sql.cjs','provenance-dedupe-sql.cjs','lane-outcomes-sql.cjs','sale-no-record-sql.cjs','today-snapshot-sql.cjs','provenance-volatile-metadata-sql.cjs','crm-access-log-sql.cjs','staged-at-index-sql.cjs')][string]$TestScript = 'held-research-queue.cjs'
)
$ErrorActionPreference = 'Stop'
# Fresh disposable cluster only. Never read application credentials or connect remotely.
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ('held-research-' + [guid]::NewGuid().ToString('N'))
$dataPath = Join-Path $testRoot 'data'
$started = $false
New-Item -ItemType Directory -Path $testRoot | Out-Null
try {
    & (Join-Path $PgBin 'initdb.exe') -D $dataPath -U postgres -A trust --no-locale -E UTF8 --no-sync
    if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
    & (Join-Path $PgBin 'pg_ctl.exe') -D $dataPath -l (Join-Path $testRoot 'server.log') -o "-h 127.0.0.1 -p $Port" -w start
    if ($LASTEXITCODE -ne 0) { throw "Test cluster failed to start; check $testRoot/server.log" }
    $started = $true
    & node (Join-Path $PSScriptRoot $TestScript) $Port $PgModule
    if ($LASTEXITCODE -ne 0) { throw 'Held research queue assertions failed' }
} finally {
    if ($started) {
        & (Join-Path $PgBin 'pg_ctl.exe') -D $dataPath -m fast -w stop
        if ($LASTEXITCODE -ne 0) { throw "Test cluster shutdown failed: $dataPath" }
    }
    # Retain logs/data for debugging; no recursive deletion or shared-cluster mutation.
    Write-Host "Local test artifacts: $testRoot"
}
