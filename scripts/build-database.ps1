[CmdletBinding()]
param(
    [string]$ServerInstance = 'localhost\SQLEXPRESS',
    [switch]$EnableVectorPreview
)

$ErrorActionPreference = 'Stop'
$database = 'GCAIMP'
$repositoryRoot = Split-Path $PSScriptRoot -Parent
$sqlcmd = Get-Command sqlcmd.exe -ErrorAction Stop

$existsQuery = "SET NOCOUNT ON; SELECT CASE WHEN DB_ID(N'$database') IS NULL THEN 0 ELSE 1 END;"
$existsResult = & $sqlcmd.Source -S $ServerInstance -E -C -b -h -1 -W -Q $existsQuery
if ($LASTEXITCODE -ne 0) {
    throw "Could not check for database '$database' on '$ServerInstance'."
}

if (($existsResult -join '').Trim() -eq '1') {
    throw "Database '$database' already exists. Refusing to replay Tables.sql or sample insertions. Use verify-database-schema.ps1 for an existing database."
}

function Invoke-SqlFile {
    param([Parameter(Mandatory)][string]$Path)

    $resolvedPath = (Resolve-Path $Path).Path
    Write-Host "Applying $resolvedPath"
    & $sqlcmd.Source -S $ServerInstance -E -C -b -i $resolvedPath
    if ($LASTEXITCODE -ne 0) {
        throw "SQLCMD failed while applying '$resolvedPath'."
    }
}

Invoke-SqlFile (Join-Path $repositoryRoot 'Tables.sql')
Invoke-SqlFile (Join-Path $repositoryRoot 'Insertions.sql')
Invoke-SqlFile (Join-Path $PSScriptRoot 'migrate-rag-material-tables.sql')
Invoke-SqlFile (Join-Path $PSScriptRoot 'migrate-vector-index-registry.sql')

if ($EnableVectorPreview) {
    Invoke-SqlFile (Join-Path $PSScriptRoot 'enable-sqlserver-vector-preview.sql')
}

& (Join-Path $PSScriptRoot 'verify-database-schema.ps1') -ServerInstance $ServerInstance -Database $database
