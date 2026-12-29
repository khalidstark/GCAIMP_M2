# GCAIMP — GIU Curriculum and Academic Innovation Management Platform

Full-stack academic management platform for curriculum governance, course offerings, learning-outcome attainment, teaching innovation, accreditation tracking, and multimodal AI-assisted curriculum evaluation, built on **SQL Server 2025**, **ASP.NET Core (.NET 10)**, **React 19 + TypeScript**, **Nginx**, and **Docker Compose**.

```mermaid
flowchart LR
    Browser["Browser"] --> Nginx["Nginx Edge Proxy (:80)"]
    Nginx --> UI["React SPA (:8080)"]
    Nginx --> API["ASP.NET Core API (:8080)"]
    API --> SQL["SQL Server 2025 (:1433)"]
    API --> AI["OpenAI-Compatible AI Provider"]
```

---

## Features Overview

### 1. Authentication & Member Profiles (`/api/auth`)
- **Cookie-based authentication** (`gcaimp.session`, `HttpOnly`, `SameSite=Lax`, 8-hour sliding expiration) with dynamic role revalidation against SQL Server.
- **Role-based access** across six institutional roles (`System Admin`, `Academic Instructor`, `Teaching Assistant`, `Dean`, `University Management`, `Curriculum Reviewer`).
- **Admin bootstrap registration** (`POST /api/auth/register-admin`), profile picture upload (`POST /api/auth/profile-picture`) displayed in the top-right header avatar with initials fallback, and automatic dev credential seeding via `AuthSeedHostedService`.

### 2. Members & Directory (`/api/members`)
- Personal profile inspection and contact editing (`GET /api/members/me/profile`, `PATCH /api/members/me/contact`).
- Levels, badges and unlockable characters worked out from the member's own records (`GET /api/members/me/activity` reads `dbo.ViewAuditLog`); nothing extra is stored in the database.
- System Admin directory management: member creation, account status updates, Instructor/TA role assignment, and System Admin-only faculty member statistics (`/api/members/faculty-stats`).

### 3. Curriculum & Approval Workflow (`/api/curriculum`)
- Program and course catalog management, program curriculum maps, and PLO coverage tracking.
- End-to-end curriculum modification workflow: author proposals, submit revisions, track proposal history, review in the Curriculum Reviewer queue, approve or escalate through the Dean, issue University Management escalation decisions, and compare or approve version snapshots.

### 4. AI Evaluation — Multimodal Curriculum RAG (`/api/curriculum-rag`)
- **Batch document ingestion**: Upload and index `.pdf`, `.pptx`, `.docx`, `.txt`, and `.md` materials (up to 50 MB each) categorized as `Textbook`, `Slide`, `Assignment`, `Exam`, or `PastExam`, stored alongside native SQL Server `VECTOR` embeddings.
- **Evaluation modes**:
  - **Slides & Ordering**: Evaluates lecture progression and coverage strictly verified against real course ILOs in SQL Server (`dbo.ViewCourseILOs`).
  - **Exam Readiness**: Plans per-question and per-part curriculum facets (`RequiredConcepts`), runs hybrid dense + lexical SQL retrieval, enforces deterministic C# grounding verification and scoring, produces plain-English evidence notes, and surfaces decoupled **Previously assessed** `PastExam` citations (with match percentages and `Near-exact repeat` badges) without inflating teaching-coverage scores.
  - **Full Course**: Combines slide/ordering analysis with exam readiness evaluation.
- **Actionable output**: One-click conversion of evaluation findings into draft curriculum modification proposals (`POST /api/curriculum-rag/evaluations/{evaluationId}/create-proposal`).

### 5. Course Offerings & Semesters (`/api/offerings`)
- Manage academic semesters, create course offerings, assign Academic Instructors and Teaching Assistants, inspect instructor/TA schedules, monitor unmet assessments, and track upcoming accreditation milestones.

### 6. Learning Outcomes & Assessments (`/api/outcomes`)
- Create and update course Intended Learning Outcomes (ILOs), map ILOs to Program Learning Outcomes (PLOs), approve mappings, and detect uncovered PLOs.
- Record offering assessments, inspect below-target metrics, record corrective actions, evaluate ILO effect changes, and monitor multi-semester attainment trends.

### 7. Teaching Innovation & Training (`/api/innovation`)
- Propose teaching innovation initiatives linked to course offerings, define and complete sequential milestones, attach file or link evidence, and manage approval decisions.
- Browse approved educational tools, schedule online or in-person training sessions, and register or cancel attendance.

### 8. Dashboards, Accreditation & Notifications (`/api/dashboards`, `/api/accreditation`, `/api/notifications`)
- Executive dashboards for **Deans** (faculty view) and **University Management** (university-wide view and tool adoption analytics).
- Accreditation review management (`/api/accreditation/reviews`) for Curriculum Reviewers.
- Real-time unread notification counter, notification read receipts, and System Admin announcement broadcasts.

---

## Role Access Matrix

| UI Tab | Allowed Roles |
|---|---|
| **Overview** | All 6 roles (`System Admin`, `Academic Instructor`, `Teaching Assistant`, `Dean`, `University Management`, `Curriculum Reviewer`) |
| **Members** | All 6 roles (directory management & faculty stats restricted to `System Admin`) |
| **Curriculum** | All 6 roles (action queues scoped per role) |
| **AI Evaluation** | All 6 roles (uploads, deletions, evaluations, and proposal creation gated by role) |
| **Offerings** | `System Admin`, `Academic Instructor`, `Teaching Assistant` |
| **Outcomes** | `Academic Instructor`, `Curriculum Reviewer` |
| **Innovation** | All 6 roles |
| **Dashboard** | `Dean`, `University Management` |
| **Notifications** | All 6 roles (broadcasts restricted to `System Admin`) |
| **Accreditation** | `Curriculum Reviewer` |

---

## Tech Stack & Repository Structure

- **Backend**: ASP.NET Core Web API (`.NET 10`), `Microsoft.Data.SqlClient`, `PdfPig`, `DocumentFormat.OpenXml`, xUnit (`backend/Gcaimp.Api.Tests`).
- **Frontend**: React 19, TypeScript 7, Vite 8, Vitest, Playwright (`frontend/`).
- **Database**: SQL Server 2025 (relational schema, stored procedures/functions, and native `VECTOR` search).
- **Infrastructure**: Docker Compose + multi-stage containers + Edge Nginx 1.27 reverse proxy.

```text
GCAIMP_M2/
├── backend/
│   ├── Gcaimp.Api/                 # ASP.NET Core (.NET 10) API, Auth, RAG & Dockerfile
│   └── Gcaimp.Api.Tests/           # xUnit regression & optional live Gemini integration tests
├── frontend/
│   ├── src/                        # React SPA pages, components, API clients & Vitest suites
│   ├── Dockerfile                  # Node 24 build + nginxinc/nginx-unprivileged SPA runtime
│   └── nginx.conf                  # Unprivileged UI server config (:8080)
├── docker/
│   ├── nginx/                      # Edge reverse proxy configs (nginx.conf, default.conf)
│   └── sql/init-db.sh              # Idempotent SQL Server 2025 schema/seed/preview bootstrapper
├── scripts/                        # PowerShell DB build/verify & SQL migration scripts
├── procedures/                     # Per-member SQL stored procedures & functions
├── executions/                     # Per-member SQL execution test scripts
├── .github/workflows/              # PR validation (check.yml) and auto-glue CI (glue.yml)
├── Tables.sql                      # Canonical database schema + RAG & Vector Registry tables
├── Insertions.sql                  # Sample academic seed data
├── Procedures.sql                  # CI-glued stored procedures and functions
├── Executions.sql                  # CI-glued execution scripts
├── docker-compose.yml              # Production-style compose stack (sqlserver, db-init, api, ui, nginx)
└── .env.example                    # Environment template for Docker Compose and AI RAG providers
```

---

## Getting Started Guide

### Option A: Docker Compose (Deployment-Ready Stack)

[docker-compose.yml](docker-compose.yml) defines four long-running services plus an idempotent one-shot database initializer:

- **`sqlserver`** (`mcr.microsoft.com/mssql/server:2025-latest`): SQL Server 2025 engine for `GCAIMP` relational data and native `VECTOR` embeddings on the isolated `internal` (`internal: true`) network.
- **`db-init`**: Waits for `sqlserver` to become healthy, creates `GCAIMP` via [Tables.sql](Tables.sql), [Insertions.sql](Insertions.sql) (when `SEED_SAMPLE_DATA=true`), and [Procedures.sql](Procedures.sql) if absent, and enables vector preview features via [scripts/enable-sqlserver-vector-preview.sql](scripts/enable-sqlserver-vector-preview.sql).
- **`api`** ([backend/Gcaimp.Api/Dockerfile](backend/Gcaimp.Api/Dockerfile)): Non-root `.NET 10` ASP.NET Core Web API on port `8080` with forwarded proxy header support, bridged across `internal` and `edge`.
- **`ui`** ([frontend/Dockerfile](frontend/Dockerfile)): Multi-stage Node 24 build served by `nginxinc/nginx-unprivileged` on port `8080` with SPA fallback and immutable asset caching on `edge`.
- **`nginx`** ([docker/nginx/nginx.conf](docker/nginx/nginx.conf), [docker/nginx/default.conf](docker/nginx/default.conf)): Public edge proxy on `${HTTP_PORT:-80}:80` routing `/api/` and `/uploads/` to `api` (60 MB max upload size, 300s RAG proxy timeouts) and `/` to `ui`.

**Persistent volumes**: `sqlserver_data` (`/var/opt/mssql`), `api_uploads` (`/app/wwwroot/uploads`), and `api_dataprotection` (`/home/app/.aspnet/DataProtection-Keys`).

1. Copy [.env.example](.env.example) to `.env` and set a strong `SA_PASSWORD` plus your `RAG_*` API key(s):
   ```bash
   cp .env.example .env
   ```
2. Validate the configuration and start the stack:
   ```bash
   docker compose config
   docker compose up -d --build
   ```
3. Open `http://localhost` (or `http://localhost:${HTTP_PORT}`).
4. Stop the stack while preserving database and upload volumes:
   ```bash
   docker compose down
   ```

To enable HTTPS in production, uncomment the TLS `server` block in [docker/nginx/default.conf](docker/nginx/default.conf), mount your certificate directory into `nginx` (`./certs:/etc/nginx/certs:ro`), expose `443:443` in [docker-compose.yml](docker-compose.yml), and set `APP_ORIGIN=https://<your-domain>` in `.env`.

### Option B: Local Development (Without Docker)

**Prerequisites**: [.NET 10 SDK](https://dotnet.microsoft.com/), Node.js 24+, and SQL Server 2025 (Express or Developer).

1. **Initialize the database** (fresh instance):
   ```powershell
   .\scripts\build-database.ps1 -EnableVectorPreview
   ```
   - `build-database.ps1` applies `Tables.sql`, `Insertions.sql`, and RAG migration scripts, then verifies every declared table via `scripts\verify-database-schema.ps1` (and refuses to overwrite an existing `GCAIMP` database).
   - When upgrading an existing database, apply `scripts/migrate-past-exam-material-category.sql`, `scripts/migrate-rag-material-tables.sql`, `scripts/migrate-vector-index-registry.sql`, and (once, after stopping older API instances) `scripts/remove-vector-sync-outbox.sql`.
2. **Configure environment & SQL connection**:
   - Connection string defaults to `localhost\SQLEXPRESS` in `backend/Gcaimp.Api/appsettings.Development.json`.
   - Copy `.env.example` to `.env` and configure your `RAG_CHAT_*` / `RAG_EMBEDDING_*` variables.
3. **Run the backend API** (listens on `http://localhost:5200`):
   ```bash
   dotnet run --project backend/Gcaimp.Api
   ```
4. **Run the frontend SPA** (listens on `http://localhost:5173`, proxying `/api` and `/uploads` to `http://localhost:5200`):
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
5. **Default dev credentials**: On startup, `AuthSeedHostedService` seeds `Password123!` for existing sample `Academic_Member` records and creates a default System Admin (`admin@giu-uni.de` / `Password123!`) if none exists.

---

## AI Evaluation (RAG) Configuration & Vector Storage

- **OpenAI-compatible providers**: Configured via `RAG_CHAT_BASE_URL`, `RAG_CHAT_API_KEY`, `RAG_CHAT_MODEL`, `RAG_EMBEDDING_BASE_URL`, `RAG_EMBEDDING_API_KEY`, and `RAG_EMBEDDING_MODEL` in `.env.example` (presets included for Google Gemini, OpenAI, xAI Grok, and Groq/Ollama).
- **SQL Server 2025 `VECTOR` storage**:
  - The API maintains one vector table per embedding endpoint/model identity and dimension (`dbo.Vector_Index_Registry`). Switching models creates a separate store without overwriting old vectors.
  - Native SQL Server `VECTOR` supports up to `1,998` `float32` dimensions or `3,996` `float16` dimensions (3,072-dim Gemini embeddings are stored as `float16`; float16/vector indexes require `scripts/enable-sqlserver-vector-preview.sql` and are not supported on SQL Server on ARM64).
  - Material chunks and vectors are written or deleted in the same SQL transaction after embeddings finish computing.
  - Retrieval uses exact cosine distance up to `50,000` filtered candidates and lazy DiskANN approximate search above `50,000`.
- **Exam vs. Past Exam separation**: Upload active exams as `Exam` and historical papers as `PastExam`. Past exams are completely decoupled from the teaching-coverage judge and never inflate readiness scores; qualifying matches appear separately under **Previously assessed**.

---

## Testing & Verification

| Suite | Command | Notes |
|---|---|---|
| **Backend unit tests** | `dotnet test backend/Gcaimp.Api.Tests/Gcaimp.Api.Tests.csproj -c Release` | Runs unit tests; live Gemini tests skip unless configured |
| **Frontend unit tests** | `cd frontend && npm test` | Runs Vitest suite (`vitest run`) |
| **Frontend lint** | `cd frontend && npm run lint` | Runs `oxlint` |
| **Frontend build** | `cd frontend && npm run build` | Type-checks (`tsc -b`) and builds Vite production bundle |
| **Frontend E2E tests** | `cd frontend && npm run e2e` | Runs Playwright tests |
| **Docker Compose validation** | `docker compose --env-file .env.example config --quiet` | Validates Compose YAML and variable interpolation |

---

## Database Collaboration & CI/CD Workflow (Milestone 2 SQL)

Each team member writes stored procedures, functions, and execution checks in their own branch and file so merges never conflict.

| File | What it is | Who edits it |
|---|---|---|
| `Tables.sql` | Creates the `GCAIMP` database and all tables | Agreed by the team |
| `Insertions.sql` | Sample data | Agreed by the team |
| `procedures/<Name>.sql` | Member stored procedures and functions | **Only that member** |
| `executions/<Name>.sql` | Member `EXEC` / `SELECT` test calls | **Only that member** |
| `Procedures.sql` | All procedures glued together | **Nobody (CI generates it)** |
| `Executions.sql` | All executions glued together | **Nobody (CI generates it)** |
| `Procedures.pdf` / `Executions.pdf` | Milestone user stories and execution rules | Nobody |
| `pdfs/Executions_<Name>.pdf` | Per-member execution subset | Nobody |
| `GCAIMP_Reference_Answers.pdf` | Reference procedures, functions, and executions | Nobody |
| `pdfs/Reference_Executions_<Name>.pdf` | Per-member reference execution checks | Nobody |

| Member | Branch | Procedures file | Executions file |
|---|---|---|---|
| Khalid | `khalid` | `procedures/Khalid.sql` | `executions/Khalid.sql` |
| Lamar | `lamar` | `procedures/Lamar.sql` | `executions/Lamar.sql` |
| Jomana | `jomana` | `procedures/Jomana.sql` | `executions/Jomana.sql` |
| Abdullah | `abdullah` | `procedures/Abdullah.sql` | `executions/Abdullah.sql` |
| Rawan | `rawan` | `procedures/Rawan.sql` | `executions/Rawan.sql` |

### SQL Workflow & Automated Checks
1. **Sync `main`** (`git pull origin main`) before starting work on your branch (`procedures/<YourName>.sql`, `executions/<YourName>.sql`).
2. **Follow SQL formatting rules**: Put `GO` between every `CREATE PROCEDURE` / `CREATE FUNCTION`; omit `USE GCAIMP;` at the top (CI adds it); test locally in order: `Tables.sql` → `Insertions.sql` → your procedures → your executions.
3. **Commit only your own SQL files** and open a Pull Request to `main`.
4. **PR validation (`.github/workflows/check.yml`)**: Automatically glues `procedures/*.sql` and `executions/*.sql` and runs `Tables.sql` → `Insertions.sql` → `Procedures.sql` → `Executions.sql` against a fresh SQL Server 2022 container (`sql-check` must pass before merging).
5. **Post-merge glue (`.github/workflows/glue.yml`)**: On merge to `main`, re-glues all files, verifies execution in SQL Server, and commits updated `Procedures.sql` and `Executions.sql` back to `main`.
