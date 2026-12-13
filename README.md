# GCAIMP · Milestone 2

GIU Curriculum and Academic Innovation Management Platform: SQL Server database, procedures and functions.

| File | What it is | Who edits it |
|---|---|---|
| `Tables.sql` | Creates the `GCAIMP` database and all tables | Agreed by the team |
| `Insertions.sql` | Sample data | Agreed by the team |
| `procedures/<Name>.sql` | Your procedures and functions (you create it on your branch) | **Only you** |
| `executions/<Name>.sql` | Your `EXEC` / `SELECT` test calls (you create it on your branch) | **Only you** |
| `Procedures.sql` | All procedures glued together | **Nobody (CI generates it)** |
| `Executions.sql` | All executions glued together | **Nobody (CI generates it)** |
| `Procedures.pdf` | User stories split between the team | Nobody |
| `Executions.pdf` | Executions split between the team (same split), with the milestone's execution rules | Nobody |
| `pdfs/Executions_<Name>.pdf` | Your own part of `Executions.pdf` | Nobody |
| `GCAIMP_Reference_Answers.pdf` | Reference answers: every procedure, function and execution, per person | Nobody |
| `pdfs/Reference_Executions_<Name>.pdf` | Reference executions for your part, to check your own calls | Nobody |

For a fresh local database, run `.\scripts\build-database.ps1`. It applies the complete table and sample-data scripts, then verifies every table declared by `Tables.sql`. It refuses to replay those scripts when `GCAIMP` already exists. For an existing database, run `.\scripts\verify-database-schema.ps1`; it exits with an error listing any missing tables.

## How we work on procedures and executions

Each team member has their own branch and their own file. Nobody writes directly in `Procedures.sql` on `main`. When you merge your branch into `main`, CI/CD glues everyone's work into the main `Procedures.sql`.

| Member | Branch | Procedures file | Executions file |
|---|---|---|---|
| Khalid | `khalid` | `procedures/Khalid.sql` | `executions/Khalid.sql` |
| Lamar | `lamar` | `procedures/Lamar.sql` | `executions/Lamar.sql` |
| Jomana | `jomana` | `procedures/Jomana.sql` | `executions/Jomana.sql` |
| Abdullah | `abdullah` | `procedures/Abdullah.sql` | `executions/Abdullah.sql` |
| Rawan | `rawan` | `procedures/Rawan.sql` | `executions/Rawan.sql` |

### Steps

1. **Get the repo and switch to your branch** (first time only):
   ```bash
   git clone https://github.com/khalidstark/GCAIMP_M2.git
   cd GCAIMP_M2
   git checkout khalid        # use your own branch name
   ```
2. **Get the latest `main` before you start working:**
   ```bash
   git pull origin main
   ```
3. **Create your files** (first time only) and write your procedures in `procedures/<YourName>.sql` and your test calls in `executions/<YourName>.sql`.
   - Your procedures are listed in `Procedures.pdf`, your executions in `Executions.pdf` (or `pdfs/Executions_<YourName>.pdf`): one `EXEC` per procedure and one `SELECT` per function, in the same order, using data from `Insertions.sql`.
   - Use the exact file name from the table above (e.g. `procedures/Lamar.sql`, capital first letter).
   - Put `GO` between each `CREATE PROCEDURE` / `CREATE FUNCTION`.
   - You don't need `USE GCAIMP;` at the top. CI adds it.
   - Don't touch other people's files, `Procedures.sql` or `Executions.sql`.
4. **Test locally** in SQL Server in this order: `Tables.sql` → `Insertions.sql` → your procedures file → your executions file.
5. **Commit and push to your branch:**
   ```bash
   git add procedures/<YourName>.sql executions/<YourName>.sql
   git commit -m "Add <procedure names>"
   git push origin <your-branch>
   ```
6. **Open a Pull Request** from your branch into `main` on GitHub. A check called **sql-check** starts automatically: it glues everyone's files and runs `Tables.sql` → `Insertions.sql` → `Procedures.sql` → `Executions.sql` on a fresh SQL Server.
   - Green ✅: the **Merge** button unlocks. Merge it.
   - Red ❌: the Merge button stays locked. Click **Details**, find the file and line that errored, fix it on your branch, push again. The check reruns by itself.
   - Pushing straight to `main` is blocked, so always go through a Pull Request.

### What the CI/CD does

**Before a merge** (`.github/workflows/check.yml`, on every Pull Request into `main`): the same glue and full run as below, but nothing is committed. `main` is protected: a Pull Request can only be merged when this check is green, and nobody can push to `main` directly.

**After a merge**

Every push or merge to `main` runs `.github/workflows/glue.yml`. It:

1. Glues every `procedures/*.sql` file into `Procedures.sql` (order: Khalid, Lamar, Jomana, Abdullah, Rawan, then any other file), and the same for `executions/*.sql` → `Executions.sql`.
2. Starts a fresh SQL Server 2022 container and runs `Tables.sql` → `Insertions.sql` → `Procedures.sql` → `Executions.sql`.
3. If everything runs without errors, it commits the updated `Procedures.sql` and `Executions.sql` back to `main`.

If the run fails (red ❌ in the **Actions** tab), `Procedures.sql` is **not** updated. This should not happen any more, because the same run has to pass on the Pull Request first.

### Rules

- One person per file. Since you only edit your own file, merges never conflict.
- Never edit `Procedures.sql` or `Executions.sql` by hand. CI overwrites them.
- Run `git pull origin main` before you start working, so your branch stays up to date.
- If you need to change `Tables.sql` or `Insertions.sql`, tell the team first, because it affects everyone's procedures.

## Web App Template (`backend/` & `frontend/`)

- **Backend (`backend/Gcaimp.Api`)**: ASP.NET Core Web API (.NET 11) connecting to `GCAIMP` via `ISqlExecutor`. Configure your SQL Server instance in `backend/Gcaimp.Api/appsettings.Development.json` (defaults to `localhost\SQLEXPRESS`).
  ```bash
  dotnet run --project backend/Gcaimp.Api
  ```
- **Frontend (`frontend/`)**: Vite + React + TypeScript app proxying `/api` requests to `http://localhost:5200`.
  ```bash
  cd frontend
  npm install
  npm run dev
  ```

### RAG vector storage

The RAG API stores embeddings in SQL Server 2025 (17.x). Apply `Tables.sql` to new databases, then run `scripts/migrate-past-exam-material-category.sql` on every database to enable the `PastExam` category (it is safe to rerun). On an existing database that predates RAG material storage, run `scripts/migrate-rag-material-tables.sql` and `scripts/migrate-vector-index-registry.sql`; run `scripts/remove-vector-sync-outbox.sql` once if upgrading from the legacy outbox version. Stop the old API before running the latter; it drops the legacy outbox trigger/table and discards queued rows. The API creates one vector table per embedding endpoint/model identity and output dimension. Switching models or dimensions creates a separate store; inactive stores are retained for rollback and reuse.

Upload the current exam being evaluated with category `Exam`; upload historical papers with category `Past exam`. During Exam Readiness and Full Course exam analysis, selected past exams can be cited separately as “Previously assessed” references. They do not count as evidence that course content was taught or affect the teaching-coverage score.

The native SQL Server `VECTOR` type is dimensioned per column. SQL Server supports up to 1,998 float32 dimensions or 3,996 float16 dimensions. The configured Gemini embedding models produce 3,072 dimensions by default, stored as float16; this reduces numeric precision. Dimensions above 3,996 are rejected. SQL Server 2025 float16 and vector-index features are preview features, so explicitly opt in by running `scripts/enable-sqlserver-vector-preview.sql`. Float16 vectors are not supported on SQL Server running on ARM64. Gemini Embedding 2 uses Google's native `embedContent` API for text and multimodal query/document inputs; document and exam-question images are passed directly to the embedding model. The chat model is used for evaluation planning and analysis, not for image extraction during indexing.

Material chunk rows and their vector rows are written or deleted in the same SQL transaction. Embeddings are computed before the transaction begins; if a database write fails, the material and vector changes roll back together. The SQL account used by the API needs permission to create the registry's dynamic vector tables and vector indexes.

The search policy uses exact cosine distance for at most 50,000 filtered candidates and approximate DiskANN search above that threshold. A DiskANN index is created lazily on the first search above the threshold; the engine requires at least 100 non-NULL vectors, which the larger candidate threshold already guarantees. Approximate search can trade some recall for speed. Changing the embedding model does not automatically regenerate existing vectors; re-ingest materials that need to move to a new model store. Existing Qdrant vectors are not copied.

## Docker Compose (Deployment-Ready Stack)

`docker-compose.yml` defines a segmented production-style stack consisting of four long-running services plus an idempotent database bootstrapper:

- **`sqlserver`** (`mcr.microsoft.com/mssql/server:2025-latest`): SQL Server 2025 engine for `GCAIMP` relational data and native `VECTOR` embeddings, attached only to the isolated `internal` bridge network.
- **`db-init`**: One-shot initializer that waits for `sqlserver` to become healthy, creates `GCAIMP` via `Tables.sql`, `Insertions.sql` (when `SEED_SAMPLE_DATA=true`), and `Procedures.sql` if absent, and enables vector preview features via `scripts/enable-sqlserver-vector-preview.sql`.
- **`api`** (`backend/Gcaimp.Api/Dockerfile`): .NET 10 ASP.NET Core Web API running as a non-root user on port `8080`, configured for forwarded proxy headers and bridged across `internal` and `edge`.
- **`ui`** (`frontend/Dockerfile`): Multi-stage Node 24 build served by `nginxinc/nginx-unprivileged` on port `8080` with SPA routing fallback and immutable asset caching on `edge`.
- **`nginx`** (`docker/nginx/nginx.conf`, `docker/nginx/default.conf`): Public reverse proxy on `${HTTP_PORT:-80}:80` routing `/api/` and `/uploads/` to `api` (with 60 MB upload allowance and 300s RAG evaluation timeouts) and `/` to `ui`.

### Persistent Volumes & Networks

- **Volumes**: `sqlserver_data` (`/var/opt/mssql`), `api_uploads` (`/app/wwwroot/uploads`), and `api_dataprotection` (`/home/app/.aspnet/DataProtection-Keys`).
- **Networks**: `edge` (external traffic between `nginx`, `ui`, and `api`) and `internal` (`internal: true`, isolating `sqlserver` and `db-init` from direct outside access).

### Usage

1. Copy `.env.example` to `.env` and set `SA_PASSWORD` (strong SQL Server password) and your `RAG_*` API key(s):
   ```bash
   cp .env.example .env
   ```
2. Validate or start the stack:
   ```bash
   docker compose config
   docker compose up -d --build
   ```
3. Stop the stack (preserving database and upload volumes):
   ```bash
   docker compose down
   ```

To enable HTTPS in production, uncomment the TLS `server` block in `docker/nginx/default.conf`, mount your certificate directory into `nginx` (`./certs:/etc/nginx/certs:ro`), expose port `443:443` in `docker-compose.yml`, and set `APP_ORIGIN=https://<your-domain>` in `.env`.


