[CmdletBinding()]
param(
    [string]$ServerInstance = 'localhost\SQLEXPRESS',
    [string]$Database = 'GCAIMP',
    [string]$TablesScript = (Join-Path $PSScriptRoot '..\Tables.sql')
)

$ErrorActionPreference = 'Stop'

$tablesScriptPath = (Resolve-Path $TablesScript).Path
$tablePattern = '(?im)^\s*CREATE\s+TABLE\s+(?<name>(?:\w+\.)?\w+)'
$expectedTables = @(
    [regex]::Matches((Get-Content $tablesScriptPath -Raw), $tablePattern) |
        ForEach-Object {
            $name = $_.Groups['name'].Value
            if ($name.Contains('.')) { $name } else { "dbo.$name" }
        } |
        Sort-Object -Unique
)

if ($expectedTables.Count -eq 0) {
    throw "No CREATE TABLE statements found in '$tablesScriptPath'."
}

$sqlcmd = Get-Command sqlcmd.exe -ErrorAction Stop
$query = @"
SET NOCOUNT ON;
SELECT s.name + N'.' + t.name
FROM sys.tables AS t
JOIN sys.schemas AS s ON s.schema_id = t.schema_id
WHERE t.is_ms_shipped = 0
ORDER BY s.name, t.name;
"@

$actualTables = @(
    & $sqlcmd.Source -S $ServerInstance -E -C -b -d $Database -h -1 -W -Q $query |
        ForEach-Object { $_.Trim() } |
        Where-Object { $_ }
)

if ($LASTEXITCODE -ne 0) {
    throw "Could not read table metadata from '$ServerInstance' database '$Database'."
}

$missingTables = @($expectedTables | Where-Object { $actualTables -notcontains $_ })
if ($missingTables.Count -gt 0) {
    throw "Schema verification failed for '$Database'. Missing tables: $($missingTables -join ', ')."
}

Write-Host "Schema verified: '$Database' contains all $($expectedTables.Count) tables declared in '$tablesScriptPath'."
