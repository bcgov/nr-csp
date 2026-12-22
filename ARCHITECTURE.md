# Architecture

How the **Coast Selling Price (CSP) System** is put together, and why. For setup and
day-to-day commands see [README.md](README.md); for security reporting and controls see
[SECURITY.md](SECURITY.md); for end-to-end testing see
[`frontend/e2e/README.md`](frontend/e2e/README.md).

> `.github/graphics/architecture.svg` is left over from the bcgov quickstart template. It
> depicts a Node/Nest API with Postgres and does **not** describe this system.

- [System overview](#system-overview)
- [Tech stack](#tech-stack)
- [Backend](#backend)
- [Data access: why there is no JPA](#data-access-why-there-is-no-jpa)
- [Invoice domain](#invoice-domain)
- [Reporting pipeline](#reporting-pipeline)
- [Caching and cold start](#caching-and-cold-start)
- [Frontend](#frontend)
- [Authentication and authorization](#authentication-and-authorization)
- [Runtime configuration](#runtime-configuration)
- [Deployment topology](#deployment-topology)
- [Testing strategy](#testing-strategy)
- [Notable constraints](#notable-constraints)

## System overview

```mermaid
flowchart LR
    Staff["Ministry staff<br/>IDIR"] --> Browser["Browser<br/>React SPA"]
    Industry["Industry submitters<br/>Business BCeID"] --> Browser
    Browser -->|"Code + PKCE sign-in,<br/>refresh and logout"| Css["BC Gov SSO (CSS)<br/>Keycloak standard realm"]
    Css -->|Federated sign-in| Idp["IDIR (Azure) /<br/>Business BCeID (SiteMinder)"]
    Fam["FAM (nr-fam)"] -->|CSP client role grants| Css
    Browser -->|"SPA assets, and /api/*<br/>with CSS access token"| Route["OpenShift route"]
    Route --> Frontend["Caddy frontend pod<br/>serves the SPA, security headers,<br/>proxies /api/*"]
    Frontend -->|/api/*| Backend["Spring Boot API pods<br/>2 in TEST, 3 in PROD"]
    Backend -.->|JWKS signing keys| Css
    Backend -->|"Upload bytes over TCP 3310"| Scanner["Shared ClamAV service"]
    Backend -->|"JDBC over TCPS<br/>(Oracle wallet)"| Oracle[("Shared Oracle THE schema<br/>tables + CSP_SP_RPT_* packages")]
```

The backend validates CSS tokens statelessly, enforces action-level `@PreAuthorize` rules, runs
the invoice domain (XML uploads and manual entry), fills JasperReports designs as PDF, CSV or
XLS, and caches reference data in Caffeine. Legacy CSP uses the same Oracle schema; see
[Legacy and modern XML intake](#legacy-and-modern-xml-intake).

The backend is **never exposed directly**. In OpenShift and in local compose alike, all traffic
enters through the frontend, which proxies `/api/*`. There is one consequence worth knowing:
TLS terminates at the OpenShift edge router, so the backend only ever sees plain HTTP and its
Spring HSTS config never fires. HSTS is therefore set at the Caddy layer instead, covering both
static responses and proxied API responses.

## Tech stack

**Backend**

| Component | Choice | Notes |
|---|---|---|
| Language | Java 21 | Builds on JDK 21, runs on a JRE 25 base image |
| Framework | Spring Boot 4.1 | Web MVC, Security, Validation, Cache, JDBC |
| Build | Maven | Surefire (unit) + Failsafe (`*IT.java`) + JaCoCo |
| Database | Oracle | `ojdbc11`, HikariCP, TCPS with an Oracle wallet |
| Data access | Spring `JdbcTemplate` | **No JPA/Hibernate** — see below |
| Logging | Log4j2 | Replaces Spring's default Logback starter throughout |
| API docs | springdoc-openapi | Swagger UI at `/api/swagger-ui.html`, local development only (`API_DOCS_ENABLED`) |
| Auth | jjwt + `jwks-rsa` | CSS access-token validation against the configured realm's JWKS |
| Caching | Caffeine | 10 reference-data caches, 12-hour TTL |
| Mapping | MapStruct | DTO ↔ domain mapping |
| Reporting | JasperReports | `.jrxml` designs; OpenPDF for PDF, Jasper's XLSX exporter for report XLS, Apache POI for table-export XLS |
| XML | JAXB + XSD | ESF submission parsing and schema validation |
| Boilerplate | Lombok | |

**Frontend**

| Component | Choice | Notes |
|---|---|---|
| Language | TypeScript 6 | |
| Framework | React 19 | |
| Build | Vite 8 | Dev server proxies `/api` to `:8080` |
| UI | IBM Carbon + `@bcgov-nr/nr-theme` | BC Gov design system on Carbon |
| Routing | React Router 8 | |
| Server state | TanStack React Query 5 | |
| HTTP | Axios | |
| Auth | `oidc-client-ts` 3.5 | Public-client PKCE login through CSS Keycloak |
| Styling | Sass | |
| PWA | `vite-plugin-pwa` | Service worker, auto-update |
| Testing | Vitest 5 | Two projects: happy-dom and real Chromium |
| E2E | Playwright + playwright-bdd | Nested project in `frontend/e2e/` |
| Serving | Caddy 2 | Production static server |

## Backend

Layered, with the invoice domain pulled out of the generic layers:

```
controller/   REST controllers; `api/` holds the OpenAPI-annotated interfaces they implement
service/      Business logic, reporting, MapStruct mappers, domain models
repository/   JdbcTemplate data access + row mappers
invoice/      The invoice domain (see below)
config/       Security, cache, datasource, Jackson, Jasper, OpenAPI, clock
filter/       JwtRequestFilter and MockRequestFilter
exception/    Domain exceptions + the global handler
util/         Constants (roles, permissions) and validation helpers
```

Controllers are split into an interface (`controller/api/*Api.java`) carrying the OpenAPI
annotations and an implementation (`controller/*Controller.java`) carrying the logic and the
`@PreAuthorize` rules. This keeps the generated API docs readable and the controllers short.

`ClockConfig` injects a `Clock` bean fixed to the business zone **America/Vancouver**, rather
than letting code call `LocalDate.now()` directly — so date-sensitive business rules are
testable without freezing system time, and don't shift with the container's timezone.

### API surface

Everything is under `/api`. With `API_DOCS_ENABLED=true` (local development only) the OpenAPI
document is at `/api/v3/api-docs` and Swagger UI at `/api/swagger-ui/index.html`, for staff roles.
Deployed environments don't serve either. `/api/health` and the readiness probe
(`/actuator/health/readiness`, not proxied by the frontend) are the only unauthenticated endpoints.

| Area | Path | Notes |
|---|---|---|
| Health | `GET /api/health` | Returns a hardcoded `UP`. **It does not check the database** — and it is the liveness probe, so a pod with a dead DB still reports healthy |
| Search / clients | `GET /api/search`, `/api/clients` | Paged invoice search and client lookup |
| Inbox | `GET /api/inbox` | The current user's review queue |
| Invoices | `/api/invoices` | CRUD, submit, duplicate, status changes, line items, CSV/PDF export, and `GET /{id}/print` (R06 for that one invoice) |
| Electronic submissions | `/api/submissions` | Multipart XML: `validate/structural`, `parse`, `validate/business`, `submit` |
| Submission history | `/api/submission-history[/{id}]` | Past submissions and their invoices |
| Sort codes | `/api/sort-codes` | CRUD plus PDF/CSV/XLS export |
| Flat price conversions | `/api/flat-price-conversions` | CRUD, copy, clear (all audited), plus PDF/CSV/XLS export |
| Lookups | `/api/lookup/*` | Reference code tables |
| Reports | `POST /api/R06` … `/api/R13` | PDF, CSV or XLS per request |

Only **write** endpoints and the invoice print carry `@PreAuthorize`. Read, report, search,
lookup, and submission endpoints require authentication but no specific role.

## Data access: why there is no JPA

This is the single most surprising thing about the backend, and the thing most likely to trip
up someone arriving from a typical Spring project.

**There are no JPA entities, no Hibernate, and no Spring Data repositories.** The
`repository/` classes are hand-written and wrap `NamedParameterJdbcTemplate`, issuing SQL
directly against the `THE` schema or calling PL/SQL packages.

The reason is the legacy database. CSP sits on a long-established Ministry of Forests Oracle
schema whose business logic lives in PL/SQL packages that return **REF CURSORs**. Those are the
contract — reimplementing them as ORM mappings would mean duplicating logic that already exists
and is relied on elsewhere. So the application calls them and maps the results.

Two custom classes exist purely to make JasperReports cooperate with that decision:

- **`PlsqlQueryExecuterFactory`** — JasperReports' compile-time verifier checks every `$P{...}`
  used in a query against an allow-list of 19 primitive/date/String types. `java.sql.ResultSet`
  isn't on it, so a report declaring a `REPORT_CURSOR` parameter — the standard shape for an
  Oracle stored procedure returning a REF CURSOR — fails to compile with "Parameter type not
  supported in query". This factory relaxes only that check.
- **`RefCursorProcedureCallHandlerFactory`** — relaxing the compile-time check isn't enough.
  JasperReports' own `OracleProcedureCallHandlerFactory`, despite the name, is dead code in the
  open-source jar: it reflectively loads a class that doesn't exist and silently returns `null`.
  This supplies the runtime REF CURSOR binding it was supposed to provide.

Both are registered for the `plsql` query language in `jasperreports.properties`, because the
R06–R13 designs were authored for JasperReports **Server**, which bundles `plsql` support as a
commercial extension absent from the open-source library.

`ValidatingDataSource` wraps the pool and runs `SELECT 1 FROM DUAL` from its constructor, so a
misconfigured or unreachable datasource fails at **startup** rather than on first query. This
applies on every profile, `local` included — see the note in [README.md](README.md) about
neither profile booting without a database.

`spring-data-commons` is on the classpath only for `Page`, `Pageable` and `Sort`; it is not
Spring Data JPA. Transactions are declared with `@Transactional` on service methods. The main
tables are `COASTAL_LOG_SALE*`, `CSP_SUBMISSION`, `LOG_SALE_SORT_CODE`,
`LOG_SALE_FLAT_PRICE_CONVERSION` (with an `_AUD` audit table), `CSP_SPECIES_GRADE_XREF`, plus
client views and code tables.

**Submission ids follow legacy's hi/lo rule; every other key is a bare `NEXTVAL`.** Legacy CSP (Hibernate 3.6)
maps `CspSubmission` with `GenerationType.SEQUENCE`, which Hibernate turns into hi/lo: one `NEXTVAL` covers
ids `NEXTVAL * 50` to `NEXTVAL * 50 + 49`. So the modern submission insert stores
`NEXTVAL * RepositoryUtils.LEGACY_HILO_ALLOCATION_SIZE`, the first id of a block legacy never gets; a bare
`NEXTVAL` would land in an old legacy block and fail with ORA-00001. Legacy's invoice, line, log source,
related-invoice, participant and flat-price-conversion entities use `GenerationType.AUTO`, which Hibernate maps to
a plain Oracle sequence even though a sequence generator is named, so modern inserts a bare `NEXTVAL` there too.

Most report templates call the Oracle stored procedures `CSP_SP_RPT_*` directly via
`<query language="plsql">{call …}`. **R13 (ad hoc) is the exception** — it uses plain SQL and
adjusts its columns at runtime with dom4j.

### Concurrent invoice edits

Without JPA there is no `@Version`, so invoices carry a hand-rolled optimistic lock, matching
legacy CSP. Every invoice response returns an opaque `version`, and every change to an existing
invoice sends it back as `?expectedVersion=`. The version covers what either app changes:

| Part | Changed by |
|---|---|
| Header `revision_count` | Every modern write; legacy header saves and status changes |
| Header `update_timestamp` | Every modern write; legacy line edits and deletes, which skip `revision_count` |
| Line count and summed line `revision_count` | Line writes from either app; legacy line adds, which touch no header column |

```mermaid
sequenceDiagram
    participant A as User A
    participant B as User B
    participant API as CSP API
    participant O as Oracle
    A->>API: GET /api/invoices/42
    API-->>A: version v1
    B->>API: GET /api/invoices/42
    API-->>B: version v1
    B->>API: PUT /api/invoices/42?expectedVersion=v1
    API->>O: Lock the invoice row (SELECT ... FOR UPDATE), then read its version
    API->>O: v1 matches: write the invoice, the version becomes v2
    API-->>B: 200, version v2
    A->>API: PUT /api/invoices/42?expectedVersion=v1
    API->>O: Lock the invoice row, then read its version (v2)
    API-->>A: 409, refresh to see the other user's changes
```

- The row lock holds until the transaction commits, so two changes sent at the same moment can't
  both pass the check.
- Legacy line adds don't take the header lock. A save reads the invoice's line ids before the
  check and only deletes lines from that set, so a line legacy adds mid-save is kept.
- `GET` reads the version in the same statement as the header, before the lines, so a later
  commit can only make it stale (a 409), never newer than the data it travels with. Write
  responses do the same: version after their last write, then the lines.
- Converted-price writes (`GET` of a PRO invoice, Save, Submit) leave `revision_count` alone,
  so they don't change the version.
- A line or group editor on the Invoice page keeps the version it opened at, so a background
  refetch can't pair its draft with a newer version. The user's own writes move it forward.
- A multi-line group edit or delete sends one request per line, each carrying the version the
  previous response returned.

## Invoice domain

Invoices arrive through two channels, deliberately kept as separate orchestrators:

```
invoice/
  submission/        Electronic (uploaded ESF-format XML)
    structural/      Parsing and XSD schema validation
      parser/        SubmissionXmlParser
      schema/        SchemaValidator (schemas/csp/mof-csp.xsd)
    business/        Business-rule validation
      rule/
        submission/  Submission-level rules
        invoice/     Invoice-level rules
        line/        Line-item-level rules
      referencedata/ Reference data the rules need
      support/       Shared rule helpers
  manual/            Manually keyed invoices (CRUD through the UI)
  shared/            Channel-agnostic models and rules
```

Validation runs in two stages: **structural** first (does this parse, and does it satisfy the
XSD?), then **business** (do the values make sense against reference data and the rulebook?).
The submission hierarchy is fixed by the schema — one submission, one submitter client, one or
more invoices, each with one or more line items.

The validation pipeline is written to be application-agnostic; everything CSP-specific is
configuration, declared under `csp.submission.validation` in `application.yml` (schema paths,
JAXB context path, envelope and body namespaces and root elements) and defaulted in
`SubmissionValidationProperties`.

> **Known duplication.** Some invariant invoice rules are currently implemented twice — once
> on the electronic path, once on the manual path — and have drifted. A planned refactor to
> extract a shared pure rule core is documented in
> [`docs/refactor-shared-invoice-rules.md`](docs/refactor-shared-invoice-rules.md). The full
> rulebook ported from the legacy app is in
> [`docs/submission-validation-business-rules.md`](docs/submission-validation-business-rules.md).

### XML upload pipeline

The upload page accepts multiple XML and ZIP files together. The browser uses
`@zip.js/zip.js` to read each ZIP in memory. It keeps the archive and entry path
in the display name and sends each XML's original bytes separately. Each uploaded
file and each ZIP's combined expanded contents have a 20 MB limit. A ZIP can
hold at most 64 entries and expand to at most 100 times its size (or 1 MB, if that is larger).
The API still accepts one XML per request, directly or in a single-XML ZIP, with a 21 MB
multipart limit.

The deployed backend scans each request before it reads the XML. Parse, structural
validation, business validation (including edits) and submit each receive new bytes.
Each needs its own clean reply from the shared ClamAV service. For direct ZIP requests
the backend scans the archive before extraction and the extracted XML before parsing.
Detection (`422 VIRUS_DETECTED`) and scanner failure (`503 VIRUS_SCAN_UNAVAILABLE`)
both stop that file before any save. A generic 503 on submit still means the outcome is unknown.

CSP checks each XML as soon as it is selected. Preview creates no records.
The XML reader preserves source positions, including inside ESF envelopes.
The preview returns field lines by invoice and item position. The issues table
and CSV use these lines and distinguish edits made after upload. The
user can edit metadata for an individual XML and review all eligible files together.
An error in any invoice blocks its entire XML. Other XMLs can proceed, including
those with warnings. Submit checks each XML again and commits one transaction per
successful XML. Its reply carries the warnings of that final check, which can differ from
the preview once an earlier XML in the batch is saved. A single-file upload opens its
numbered receipt. A batch lists the receipt links and distinguishes excluded files, refused
saves and unconfirmed results. The results are kept in the browser's history entry, without
the files, so opening a receipt and going back shows them again.
After a lost response, check Submission History before submitting that XML again.

CSP stores the submitted data and staff decisions. It does not archive the source
files. This path has no ESF dependency.

```mermaid
sequenceDiagram
    participant U as Upload page
    participant B as CSP API
    participant C as Shared ClamAV
    participant O as Oracle
    U->>U: Expand ZIPs and list individual XMLs
    Note over B,C: Each request needs a clean scan to continue
    loop Each XML
        U->>B: POST parse (XML)
        B->>C: Scan original bytes
        B->>B: Locate the body in the original XML stream, check the XSD, parse
        B-->>U: Submission preview or structural errors
        opt Parsed successfully
            U->>B: POST validate/business (repeat after relevant edits)
            B->>C: Scan this request's bytes
            B->>O: Reference data and existing invoices
            B-->>U: Validation result and issues
        end
    end
    U->>U: Review eligible XMLs and confirm Submit
    loop Each confirmed XML in order
        U->>B: POST submit (XML and edited metadata)
        B->>C: Scan this request's bytes
        B->>B: Parse, apply edits, check client scope (403 if denied) and invoice rules
        alt All invoices accepted
            B->>O: One transaction for submission (INB) and invoices (DFT)
            alt Committed
                O-->>B: Saved
                B-->>U: Submission number
            else Constraint violation
                O-->>B: Insert failed
                B-->>U: Save refused after rollback
            end
        else Validation failed
            B-->>U: Refusal and issues
        end
    end
```

### Legacy and modern XML intake

ESF queues a validated file as Submitted. Legacy CSP reads the file from the queue,
validates its invoices and sends an intake result to ESF. An import into the CSP Inbox
reports In Progress. A validation failure can report Rejected. Legacy staff decisions
can send further messages, including individual rejection reasons and a final Accepted
or Rejected outcome. ESF displays the status sent back to it. Check invoice decisions
in CSP when reconciling a receipt, since the ESF status alone cannot establish approval.

Modern CSP has no queue reader: submitters upload the same ESF-format XML in the app and
follow it in Submission History. Both apps write the same tables, so legacy keeps importing
ESF submissions for as long as it runs.
Modern numbers each saved XML (`SUBMISSION_ID`) from CSP's own `CSP_ELECTRONIC_SUBMISSION_SEQ` and writes
nothing to ESF. A manual entry has no number.

```mermaid
flowchart LR
    Sub["Industry submitter"]

    subgraph Legacy["Legacy CSP"]
        E[ESF]
        Q["Oracle submission queue"]
        A["CSPQueueAgent<br/>parse, validate, persist"]
        S["CSPStatusAgent"]
        E --> Q --> A
        A --> S -->|Accepted or rejected status| E
    end

    subgraph Modern["Modern CSP (this repo)"]
        UI["Upload Submission page<br/>Business BCeID or staff"]
        API["/api/submissions"]
        UI --> API
    end

    D[("Shared Oracle THE schema<br/>CSP_SUBMISSION, COASTAL_LOG_SALE*")]

    Sub -->|Legacy XML submission| E
    Sub -.->|After cutover: same XML, uploaded| UI
    A -->|Invoices start in PRO| D
    API -->|Invoices start in DFT| D
```

### Invoice and submission status

An invoice's status decides which actions the Invoice page offers. Codes are the
`INVENTRYSTATUS_*` constants.

```mermaid
stateDiagram-v2
    [*] --> DFT: Create, duplicate or XML submit
    DFT --> PRO: Submit
    UNA --> PRO: Submit
    PRO --> APP: Approve
    UNA --> APP: Approve
    PRO --> REJ: Reject
    UNA --> REJ: Reject
    PRO --> CAN: Cancel
    UNA --> CAN: Cancel
    APP --> UNA: Unapprove
    PRO --> DFT: Save
    UNA --> DFT: Save
    DFT --> [*]: Delete
    PRO --> [*]: Delete
    note right of DFT
        Any line-item add, edit or delete also returns
        the invoice to DFT (adding is blocked on APP).
        Saving a replacement invoice cancels the
        invoices it replaces.
    end note
```

Each invoice belongs to a `CSP_SUBMISSION`. Invoice actions set the submission's status
directly; it is not recalculated from its invoices otherwise:

```mermaid
stateDiagram-v2
    [*] --> LOB: Manual invoice created
    [*] --> INB: XML submission saved
    LOB --> INB: Submit an invoice
    INB --> INB: Submit an invoice
    INB --> LOB: Save an invoice
    INB --> COM: Decide the last PRO invoice, any APP
    INB --> REJ: Decide the last PRO invoice, none APP
    COM --> INB: Resubmit an invoice
    REJ --> INB: Resubmit an invoice
    COM --> LOB: Save an invoice
    REJ --> LOB: Save an invoice
```

Save, or a line-item change on an invoice that isn't DFT, sets LOB. Submit sets INB. Approve,
Reject and Cancel ("decide") set COM or REJ once no PRO invoices remain, and otherwise leave the
submission alone. Unapprove and Duplicate never change it. An uploaded submission starts in INB
with every invoice still DFT, so each invoice is submitted (the submission stays INB) before any
can be decided.

Reject, Cancel and Unapprove need a changed reviewer comment, and the user who entered an
invoice can't approve it.

## Reporting pipeline

Seven reports — R06, R07, R08, R10, R11, R12, R13 (there is no R09) — each with a `.jrxml` design in
`backend/src/main/resources/reports/`, plus a `_CSV` variant and subreports where needed. Each
has a controller (`R06Api`…`R13Api`), a service, and a frontend page.

A report request flows: controller → service → PL/SQL call returning a REF CURSOR → Jasper
fills the design → export as **PDF** (OpenPDF), **CSV** (the `_CSV` design variant), or **XLS**
(an .xlsx workbook from Jasper's XLSX exporter, filled from the PDF design).

Font handling is explicit: `fonts.xml` and `jasperreports_extension.properties` register the
font extensions Jasper needs, and ICU4J backs text layout. Without these, PDF output falls back
to substituted fonts and the layouts shift.

## Caching and cold start

Reference data — species, grades, invoice and submission statuses, maturity codes, FOB codes,
modelling codes, species/grade combinations — is small, changes rarely, and was being queried on
demand. `CacheConfig` defines 10 Caffeine caches with a 12-hour TTL and a 1,000-entry ceiling.

Sort codes are not cached. Table Maintenance edits them, and each backend pod has its own cache,
so an edit would leave the other pods serving the old list for up to 12 hours.

Caching alone doesn't help the *first* request into a fresh pod, so
`ReferenceDataWarmupService` implements `ApplicationRunner` and populates every cache at
startup, including the per-species grade lists so the first filtered dropdown is warm too.

The reasoning and measurements are in
[`docs/investigations/reference-data-cold-start.md`](docs/investigations/reference-data-cold-start.md).

## Frontend

```
src/
  pages/        One folder per route — 17 pages
  components/
    Form/       Carbon-based inputs: autocompletes, multi-selects, editable tables
    Layout/     Header, side nav, profile panel, theme toggle, mock role selector
    core/       Modals, tables, tags, empty/loading states, file drop zone
  context/      auth, theme, layout, notification, pageTitle providers
  config/       API client, FAM config, React Query defaults, test setup
  hooks/        Shared hooks
  utils/        Shared helpers
```

Routes map to the domain: `Search`, `SubmissionHistory` (list and detail),
`UploadSubmission`, `Inbox`, `Invoice` (list and detail), `SortCode`, `FlatPriceConversion`,
the seven report pages, plus `Welcome`, `NotFound`, and a `/logout` route that immediately
redirects to the welcome screen.

**Server state is React Query's job**; component state is not used as a cache. Defaults are
deliberately quiet for a low-churn internal app — 3-hour `staleTime` and `gcTime`, no refetch
on window focus, no retry (`config/react-query/config.ts`). Table and search state persist in
`sessionStorage` via `usePersistentState`. There is no Redux or other global store.

**The axios client** (`config/api/request.ts`) uses `baseURL: '/api'` and a 60-second timeout.
A `401` from the backend or an expired/revoked refresh token triggers sign-out. Temporary
SSO/network renewal failures preserve credentials so the session can recover.

> **No types are generated from OpenAPI.** Each `services/*.service.ts` hand-writes its
> TypeScript types alongside the React Query hooks, so a backend DTO change has to be mirrored
> by hand. Nothing fails at build time if you forget.

The auth provider is chosen at runtime — `AuthProvider` returns a mock provider or the real
OIDC one depending on `env.mockUser`. Mock auth requires both the runtime opt-in and a local
hostname; deployed configuration disables it.

The PWA service worker uses a `navigateFallbackDenylist` for `/^\/api\//`. Without it, Workbox
applies the SPA navigation fallback to API navigations and serves the React shell when you open
Swagger UI.

## Authentication and authorization

```mermaid
sequenceDiagram
    participant F as FAM (nr-fam)
    participant U as Browser (React)
    participant S as CSS (Keycloak)
    participant I as IDIR / Business BCeID
    participant B as CSP API
    F->>S: Grant CSP_ADMIN / CSP_APPROVE / CSP_ENTRY / CSP_VIEW, or CSP_SUBMITTER per forest client
    U->>S: Authorization request with PKCE and a provider hint
    S->>I: Federated sign-in
    I-->>S: Authenticated identity
    S-->>U: Redirect to /authCallback with code
    U->>S: Exchange code and PKCE verifier
    S-->>U: Access, ID and refresh tokens
    U->>B: /api request with bearer access token
    B->>B: Validate signature (JWKS), issuer, azp, typ, expiry and identity provider
    B->>B: Map client_roles to ADMIN / APPROVE / ENTRY / VIEW, or SUBMITTER + FOREST_CLIENT-n
    B-->>U: Response limited to the caller's ClientScope
    Note over U,S: Near expiry, one shared refresh renews the tokens
    opt VITE_OIDC_SITEMINDER_LOGOUT_URL is configured
        U->>I: Log off SiteMinder (ends the Business BCeID session)
        I-->>U: Redirect to CSS end-session
    end
    U->>S: End session with id_token_hint
    S-->>U: Return to the CSP welcome page
```

**Sign-in.** `oidc-client-ts` uses authorization code with PKCE against a public CSS Keycloak
client, with roles managed in FAM. OIDC user/state data lives in tab-scoped `sessionStorage`.
IDIR MFA and Business BCeID use provider hints; login alone does not grant application access.
The SPA handles `/authCallback`, restores a same-origin application route, and sends the access
token as a bearer token on every `/api` call.

**Signed-out deep links.** `ProtectedRoute` redirects a signed-out visitor to the welcome page
at `/`, passing the requested path, query and hash as `returnTo` in router state. The chosen
provider button starts sign-in with that `returnTo` saved in local OIDC state, and
`getOidcReturnPath` restores it on `/authCallback` only when it is a same-origin route.

```mermaid
sequenceDiagram
    participant Browser
    participant SPA as CSP SPA
    participant CSS as CSS Keycloak
    Browser->>SPA: open /submission-history/9001 signed out
    SPA->>Browser: ProtectedRoute redirects to / with returnTo
    Browser->>SPA: click IDIR or Business BCeID
    SPA->>CSS: authorize with kc_idp_hint, returnTo kept in OIDC state
    CSS->>SPA: /authCallback?code&state
    SPA->>CSS: exchange code (PKCE)
    SPA->>Browser: replace URL with returnTo
```

**Token validation.** The backend is stateless — no sessions, no CSRF token (there is no
browser-automatable credential to exploit, since the credential is an `Authorization` header on
a stateless request). `JwtRequestFilter` and `JwtService` use `jwks-rsa` and jjwt to validate
the CSS realm's RS256 signature, exact issuer and `azp`, `typ=Bearer`, expiry, supported
identity provider, and directory username for auditing. Real auth requires
`CSP_OIDC_ISSUER_URI` and `CSP_OIDC_CLIENT_ID`; the JWKS URI is derived from the issuer unless
`CSP_OIDC_JWKS_URI` overrides it. `/api/health` and `/actuator/health/readiness` are the only
public paths; the upload
and submission-history endpoints also admit `SUBMITTER`. Search, lookups, and manual invoice
entry endpoints also admit `ENTRY`. The remaining `/api/**` requests require `ADMIN`,
`APPROVE` or `VIEW`.

**Mock auth.** `MockRequestFilter` is registered only when `auth.mock.enabled` is true and
installs a synthetic authentication from `AUTH_MOCK_IDENTITY_PROVIDER` and `AUTH_MOCK_ROLES`, or
from the identity the local UI's mock role selector sends, mapped by the same `CspAuthorities` as
real tokens. It is an
`Optional<MockRequestFilter>` injection, so when mock auth is off the filter does not exist in
the context at all.

**Role and action checks.** Internal roles are `ADMIN`, `APPROVE`, `ENTRY`, `VIEW`, and `SUBMITTER`, held
as plain authorities with no `ROLE_` prefix; a submitter also holds one `FOREST_CLIENT-<number>`
authority per client. CSS roles come from `client_roles`, falling back only to
`resource_access.<configured client>.roles`, and match exactly but case-insensitively.
`CSP_ADMIN`, `CSP_APPROVE`, `CSP_ENTRY` and `CSP_VIEW` grant the staff authority to IDIR/IDIR MFA identities
only.
`CSP_SUBMITTER_FOREST_CLIENT-<8 digits>`, which FAM issues once per forest client for a
forest-client-scoped role, grants `SUBMITTER` to Business BCeID identities only; it is parsed
the way FAM's `CssRoleNaming.parse` does. Bare roles, suffix aliases, foreign roles, `FAM:`
bookkeeping roles and other identity providers grant none. Backend `CspAuthorities` and frontend
`famRoles.ts` implement this mapping; the API enforces it.

`ClientScope` is the forest-client boundary: every client for staff, the held clients for a
submitter, and never an empty list. Submission validate/submit refuse with 403, before the
business rules (which look up the submitting party's invoices), when the submission client or
any invoice's submitting party is out of scope, and every submission-history query adds `sub.client_number IN (:clientNumbers)` for a submitter.

Controllers declare a specific action string from the FAM permission matrix:

```java
@PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Approve')")
```

`PermissionConstants.ROLE_PERMISSIONS` maps each role to its set of permitted actions, and
`PermissionService` evaluates the SpEL. The frontend mirrors the same catalogue in
`context/auth/permissions.ts` to decide which buttons to render — **the two must be kept in
sync**; the backend is the enforcement point and the frontend is only a UX affordance.

**Session lifecycle.** `service/oidc-service.ts` shares one refresh operation between API
requests and user activity, avoiding concurrent use of a rotating refresh token. Logout reads
the ID-token hint before clearing local credentials, then redirects through the configured CSS
realm back to `/`. When `VITE_OIDC_SITEMINDER_LOGOUT_URL` is set it logs off SiteMinder first,
because ending the Keycloak session doesn't end the SiteMinder session behind Business BCeID. There is no legacy broker popup. The app retains its
30-minute inactivity limit and cross-tab activity/logout messages; temporary SSO/network
renewal failures preserve the session, while expired/revoked refresh tokens end it.

**Idle warning.** `IdleTimeoutWatcher` opens a "You're about to be logged out" dialog five minutes
before the idle sign-out, with a countdown. While it is open, activity in that tab no longer
counts: only **Stay logged in** (a forced token renewal, then a "You're still logged in" toast,
the app's only toast) or activity in another tab keeps the session. A renewal that SSO rejects
ends the session; a temporary failure keeps it.

```mermaid
stateDiagram-v2
    [*] --> Active: Sign in
    Active --> Active: Activity in any tab
    Active --> Warning: idleTimeoutMinutes − 5 min idle
    Warning --> Active: Stay logged in, or activity in another tab
    Warning --> SignedOut: Countdown ends, or Log out
    SignedOut --> [*]: Welcome page (banner after a timeout)
```

## Runtime configuration

Nothing environment-specific is baked into the frontend build. The SPA reads
`window.appConfig` from `public/config.js` at runtime:

- **In OpenShift** — a ConfigMap defined in `common/openshift.init.yml` is mounted over
  `/usr/share/caddy/config.js`. Changing CSS values needs a rollout, not a rebuild.
  This template is the canonical definition of the key set.
- **Locally** — `public/config.js` is a tracked, empty placeholder, and a localhost origin uses
  mock auth until CSS is configured. For real DEV login, set `VITE_OIDC_ISSUER_URI` and
  `VITE_OIDC_CLIENT_ID` in the git-ignored `frontend/.env` (see `frontend/.env.example`) and
  disable backend mock auth. Callback and logout URLs are computed from the current browser
  origin. These are public browser settings; never store credentials or commit machine-specific
  overrides.

The ConfigMap is created in the **init** step rather than the deploy template, because that is
where environment-scoped GitHub variables resolve correctly. `CSP_OIDC_ISSUER_URI` and
`CSP_OIDC_CLIENT_ID` are variables in each of `dev`, `test`, and `prod`, not secrets. No new
browser secret is required.

The backend is configured by Spring profiles in `application.yml`: `local` (empty fallbacks,
mock auth on, DEBUG logging) and `prod` (every value required, injected as env vars). Hikari
pool settings are tuned for the OpenShift→Oracle network path — `keepalive-time` pings idle
connections so firewalls can't silently drop them, and `max-lifetime` recycles well inside any
server-side idle limit.

## Deployment topology

Each deployment gets its own **zone**: `test`, `prod`, or — for PR environments — the **PR
number mod 50**. Every object name carries the zone, so environments are isolated. PR zones run
lite: one replica, no HPA or PDB. Two deployments per zone:

**Frontend pod** — Caddy on port 3000, serving static files and proxying `/api/*`. The Dockerfile
rebuilds the standard Caddy release with patched Go dependencies and updates the runtime OS
packages. Its binary has no file capabilities, so it can run under OpenShift's restricted SCC
with `allowPrivilegeEscalation=false`. Port 3000 needs no bind capability.

**Backend pod** — an **init container** uses the same image digest as the application and runs
`initialize-oracle-truststore.sh` first. It reads Oracle's server certificate on port 1543 (TCPS),
imports it into a truststore protected by `KEYSTORE_SECRET`, and writes the completed store into
the shared `/cert` volume. The main container mounts that volume and its
entrypoint merges the wallet certificate into the JVM trust store before the app starts. This
is why the JDBC URL must use the TCPS descriptor form: the short form bypasses the wallet.

**Replicas and sizing.** TEST runs two backend and two frontend pods, and PROD runs three of each.
`merge.yml` and `release-prod.yml` pass the counts and backend requests; the template defaults are
the PR profile. Each namespace's quota caps requests at 500m CPU and 2Gi memory. PROD's
numbers fit three frontends and four backends, because a replaced pod counts against the quota
until it has stopped. If a long request keeps a pod draining past its replacement's startup, the
next replacement waits for quota and the rollout pauses at two ready backends. The backend
replaces one pod at a time (`maxSurge: 0`), so the API stays up during a rollout. A new pod is
ready only once Spring's readiness probe reports it, after the cache warm-up, so a release that
fails to start leaves the remaining old pods serving. A `preStop` sleep keeps a stopping pod
serving until the Service drops it, and Spring's graceful shutdown then gives in-flight requests
60 seconds. Backend pods are spread across nodes. Their limits are 2 CPU and 2Gi, the namespace's default memory limit, which the JVM
sizes its heap from.

**Pod hardening.** Both deployments run non-root with `readOnlyRootFilesystem: true`, all
capabilities dropped (`drop: ["ALL"]`), and `automountServiceAccountToken: false`.

**Network isolation.** NetworkPolicies in `common/openshift.init.yml` allow ingress to the
frontend only from the OpenShift router, and to the backend only from frontend pods **in the
same zone** plus the cluster monitoring namespace. The backend has no Route of its own, so it
is unreachable from outside the namespace — which is also why there is no CORS configuration
anywhere: the SPA and the API share an origin.

**Ordering.** `common/openshift.init.yml` is applied first and creates the Secrets, ConfigMaps
(including `config.js`) and NetworkPolicies; the two deploy templates follow.

Image rollout differs by zone. PR deploys pass the immutable head SHA as the image tag, so
every push changes the pod spec and forces a rollout. Test and prod pin images by digest, and
redeploying the same digest would leave the Deployment unchanged under `oc apply` — so a commit
stamp on the pod template forces the rollout instead.

### Release flow

PROD never builds its own images. It promotes the exact image digests that passed TEST.

```mermaid
flowchart LR
    PR["Pull request"] -->|"PR workflow: build images,<br/>deploy zone = PR number mod 50"| Zone["PR zone<br/>(dev environment)"]
    PR -->|Merge to main| Merge["Merge workflow"]
    Merge -->|"Deploy the PR's images,<br/>run tests"| Test["TEST"]
    Merge -->|"Record image digests<br/>(release-candidate artifact)"| Candidate[("Tested candidate")]
    Tag["Tag the tested main commit<br/>vX.Y.Z"] --> Release["Release PROD<br/>(manual dispatch)"]
    Candidate --> Release
    Release -->|"Same digests,<br/>vanity route + TLS"| Prod["PROD"]
```

Every PR builds both images from its head commit. The Merge workflow deploys the images tagged
with the merged PR's head SHA, and only when that head has the merged commit's exact tree, which
a squash merge gives only when the PR was up to date with `main`. A PR merged while behind `main`
fails the Merge run before TEST changes, so TEST and the release candidate never run code older
than the commit they are recorded for. The candidate records that commit's tree, and Release PROD
refuses a candidate whose tree is missing or differs, which rules out every candidate recorded
before this check.

`Release PROD` refuses a tag whose commit has no successful TEST run. The Merge workflow ignores
root-level Markdown files (`*.md`) and `.github/graphics/**`, so a merge that changes only those
doesn't redeploy TEST. Markdown under `docs/` or elsewhere still does.

## Testing strategy

| Layer | Tool | Scope |
|---|---|---|
| Backend unit | JUnit 5 + Mockito (Surefire) | Services, rules, mappers |
| Backend integration | Failsafe + Testcontainers (`gvenzl/oracle-free`), bootstrapped by `db/test-bootstrap.sql` (creates the `THE` schema, seed data, and stub `CSP_SP_RPT_*` procedures) | `*IT.java` — controllers and reports against a real Oracle. Skipped when Docker isn't available |
| Frontend unit | Vitest, happy-dom | `*.unit.test.{ts,tsx}` |
| Frontend component | Vitest, real Chromium | `*.browser.test.{ts,tsx}` — opt-in via `VITEST_BROWSER_ENABLED` |
| API integration | Node suite in `common/tests/integration` | Run against a deployed zone in CI |
| End-to-end | Playwright + playwright-bdd | `frontend/e2e/` — Gherkin features against the full stack |

Coverage is reported to SonarCloud per component. The backend merges unit and integration
coverage into a single JaCoCo report so integration-only code paths aren't reported as
uncovered.

The e2e suite deserves a specific note: `.feature` files are the executable specification,
re-grounded from each use case's legacy Gherkin onto the current app's routes, fields, and
seeded data. Scenarios tagged `@discovered-divergence` track **confirmed application defects**
and fail on purpose — they are excluded from the default `npm test` so its exit status stays
meaningful, and run separately via `npm run test:divergences`. See
[`frontend/e2e/README.md`](frontend/e2e/README.md).

## Known quirks and technical debt

Things that are genuinely worth fixing or confirming:

- **Local dev needs a real DB and a JWKS URL.** `ValidatingDataSource` and `JwtService` both
  fail at startup when these are missing, on every profile — the `local` profile's "empty
  fallbacks" do not make the app self-contained.
- **Role names in `.env.example` were wrong** (now fixed): it listed `CSP_VIEWER` /
  `CSP_SUBMITTER` / `CSP_APPROVER`, but the code matches `_VIEW`, `_APPROVE`, `_ADMIN`.
  Someone should still confirm which group names FAM actually issues.
- **Read endpoints have no action-level check.** Staff read endpoints rely on the `/api/**`
  staff-role rule; only write endpoints and the industry-capable submission endpoints declare an
  action. In the UI, each route's page action (`routes/access.ts`) gates `ProtectedRoute` and the
  side nav.
- **Unused serving certificate.** The backend Service requests an OpenShift serving cert and
  mounts it at `/etc/tls-certs`, but the app serves plain HTTP on 8080 and never reads it.
- **Java 21 compile, JRE 25 runtime.** `backend/Dockerfile` builds on Temurin 21 and runs on a
  JRE 25 base; bytecode targets 21.
- **Invoice status rules live only in the UI.** The API accepts Approve, Reject, Cancel and
  Unapprove from any status, and Delete from any status but APP. Only the Invoice page limits
  them to the transitions in [Invoice and submission status](#invoice-and-submission-status).
- **Uploaded XML invoices start in DFT.** Legacy ESF intake started them in PRO, ready for
  review. Which one the business wants is still open.
- **`/api/health` doesn't check anything.** It returns a hardcoded `UP` and is wired as the
  liveness probe, so a pod with an unreachable database still reports healthy.
- **Stale comments and template leftovers:**
  - `docs/investigations/reference-data-cold-start.md` describes `ConcurrentMapCacheManager`;
    the code has since moved to Caffeine.
  - `frontend/openshift.deploy.yml`'s header says config is baked into the image; it is
    injected at runtime.
  - `.github/graphics/*` (the architecture SVG shows Node/Postgres), the SchemaSpy job, and
    `API_NAME: nest` in `reusable-tests.yml` are all quickstart-template leftovers.

## Notable constraints

Things that look like mistakes but are deliberate:

- **No JPA.** Hand-written `JdbcTemplate` repositories over PL/SQL REF CURSORs. See above.
- **Two custom Jasper classes** exist to work around dead code and an over-strict verifier in
  the open-source JasperReports jar.
- **Log4j2 replaces Logback**, with the default starter excluded from every Spring dependency.
- **CSRF is disabled** — correct for a stateless bearer-token API with no session cookie.
- **HSTS is set at Caddy, not Spring**, because TLS terminates at the edge router.
- **`@playwright/test` is pinned exactly** in the e2e project; the reason is in its README.
- **The Vitest browser project is opt-in**, because Vitest initialises the Playwright provider
  at startup otherwise, triggering an unwanted Chromium download.
- **The Vite dev server ignores `e2e/` subpaths** when watching, or the nested e2e project's
  artifacts trigger full page reloads and a rescan of thousands of irrelevant files.
