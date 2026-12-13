#!/usr/bin/env bash
set -euo pipefail

SQLCMD="/opt/mssql-tools18/bin/sqlcmd"
DB_SERVER="${DB_HOST:-sqlserver},1433"
SEED_SAMPLE_DATA="${SEED_SAMPLE_DATA:-true}"
ENABLE_VECTOR_PREVIEW="${ENABLE_VECTOR_PREVIEW:-true}"

if [[ -z "${SA_PASSWORD:-}" ]]; then
    echo "SA_PASSWORD must be set." >&2
    exit 1
fi

run_sql_query() {
    local query="$1"
    "$SQLCMD" -S "$DB_SERVER" -U sa -P "$SA_PASSWORD" -C -b -h -1 -W -Q "$query"
}

run_sql_file() {
    local file="$1"
    echo "Applying $file..."
    "$SQLCMD" -S "$DB_SERVER" -U sa -P "$SA_PASSWORD" -C -I -b -i "$file"
}

db_exists="$(run_sql_query "SET NOCOUNT ON; SELECT CASE WHEN DB_ID(N'GCAIMP') IS NULL THEN 0 ELSE 1 END;" | tr -d '[:space:]')"

if [[ "$db_exists" == "0" ]]; then
    echo "GCAIMP database not found; initializing schema and stored procedures..."
    run_sql_file "/sql/Tables.sql"

    if [[ "${SEED_SAMPLE_DATA,,}" == "true" ]]; then
        run_sql_file "/sql/Insertions.sql"
    else
        echo "Skipping sample data (SEED_SAMPLE_DATA=$SEED_SAMPLE_DATA)."
    fi

    run_sql_file "/sql/Procedures.sql"
else
    echo "GCAIMP database already exists; skipping Tables.sql, Insertions.sql, and Procedures.sql."
fi

if [[ "${ENABLE_VECTOR_PREVIEW,,}" == "true" ]]; then
    run_sql_file "/sql/enable-sqlserver-vector-preview.sql"
else
    echo "Skipping SQL Server vector preview configuration (ENABLE_VECTOR_PREVIEW=$ENABLE_VECTOR_PREVIEW)."
fi

echo "Database initialization complete."
