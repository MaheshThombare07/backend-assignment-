# Report — Task REST API: Approach & Algorithm Choices

## 1. Problem decomposition

The assignment is a CRUD API over a single resource (`tasks`) with in-memory persistence. I split it into five concerns and kept them deliberately flat inside one file (`server.js`), because the codebase is small enough that extra layers (routers/services/repositories) would add navigation cost without benefit:

| Concern | Location | Mechanism |
|---------|----------|-----------|
| Routing | 5 route handlers + 2 middleware | Express 5 `app.get/post/put/delete` |
| Validation | `validateTaskBody()` | single reusable function, shared by POST and PUT |
| Persistence | module-scoped `tasks` array + `nextId` counter | plain array, no I/O |
| Query processing (list) | `GET /tasks` handler | filter → sort → paginate pipeline |
| Errors | catch blocks + 2 terminal middleware | central JSON error contract |

**Design decision — single validation function with a `partial` flag.** PUT requires full replacement, so both handlers call the same validator with `partial: false`. The flag exists to support a future PATCH endpoint without duplicating rule code. Rules are collected into a `details[]` array instead of failing on the first violation, so the client sees *all* problems in one round trip (better DX than fail-fast for form-style clients).

## 2. Data structure choice: array vs. object/map

**Chosen: `Array<Task>` + a separate `nextId` counter.**

| Option | Lookup by id | Ordered listing | Delete | Verdict |
|--------|--------------|-----------------|--------|---------|
| `Array` | O(n) linear scan | natural order, slice-able for pagination | `splice` O(n) | **selected** |
| `Map<id, Task>` | O(1) | needs `Array.from()` before every sort/page | O(1) | rejected |

Rationale: the workload is an in-memory demo with n ≈ dozens of tasks. Every operation except lookup is O(n) or O(n log n) anyway (sorting dominates), so O(1) id lookup buys nothing and costs an extra conversion step before sorting/pagination. The array also keeps `GET /tasks` implementation trivial: one ordered collection flows through filter → sort → `slice`.

`findTask(id)` is a thin helper (`tasks.find(t => t.id === id)`) so the O(n) scan exists in exactly one place — if the store were later swapped for a `Map` or a database, only this helper and `delete` change.

## 3. Identifier generation

Monotonic in-memory counter (`nextId++`), **not** `Date.now()` or `crypto.randomUUID()`:

- Integer ids keep URLs readable (`/tasks/7`), match the assignment's `:id` contract, and make the "400 on non-integer id" rule meaningful.
- A counter guarantees uniqueness even if two tasks are created within the same millisecond (a real risk with timestamp ids).
- Ids are never reused after deletion, so a stale client reference can never silently address a *different* task — it correctly gets 404.

Trade-off accepted: ids are not globally unique across server restarts, which is irrelevant for an in-memory store.

## 4. List endpoint: the `GET /tasks` pipeline

### 4.1 Stage order

```
raw array → [1] filter → [2] sort → [3] paginate → { data, pagination }
```

**Why filter first?** Pagination must operate on the *result set the user asked for*; slicing before filtering would return fewer items than `limit` and produce an incorrect `totalPages`. Filtering first also shrinks the sort input, so `O(n log n)` sorting runs on the smallest possible collection.

**Why paginate last?** Offsetting before sorting would page through an arbitrary order — classic "page 2 repeats/loses items" bug.

### 4.2 Complexity

Let n = tasks, k = items matching the filter (k ≤ n), L = limit.

| Stage | Time | Space |
|-------|------|-------|
| Filter (status/completed/q) | O(n · s) where s = avg string length scanned | O(k) new array |
| Sort (`Array.prototype.sort`) | O(k log k) comparisons | O(k) (V8 introsort, in-place-ish) |
| Paginate (`slice`) | O(L) | O(L) |
| **Total** | **O(n·s + k log k)** | **O(k)** |

For the expected n (≤ a few thousand) this is comfortably sub-millisecond; no index structures are justified. Because filters produce a *new* array (`filter` returns a copy), the in-memory store is never mutated by a read — a correctness requirement, since sorting a filtered view in place would scramble the stored order.

### 4.3 Filtering details

- `status` and `completed` are exact-match predicates (cheap, O(1) per task).
- `q` runs a case-insensitive substring test against **both** `title` and `description`, implemented as `q = input.toLowerCase()` hoisted *outside* the predicate so the input is lowercased once instead of once per task (avoids an unnecessary O(k) allocation inside the hot loop). Result: `title.toLowerCase().includes(q) || description.toLowerCase().includes(q)` — short-circuits on the first match.
- Filters compose conjunctively (AND), which is the least surprising semantics for a REST list endpoint.

### 4.4 Sorting

Single-key sort with a comparator, not a multi-key chain:

```js
(av < bv ? -1 : av > bv ? 1 : 0) * order
```

- `order` (`asc`/`desc`) multiplies the comparator result — one code path instead of an if/else pair, and `order` is normalized to `±1` once rather than per comparison.
- Whitelist (`allowedSorts`) before use: this prevents prototype-pollution-style surprises (`?sortBy=__proto__`) and makes an unknown value degrade gracefully to `id` rather than throwing a 500.
- Ties are left unbroken (returns 0). Deterministic tie-breaking by `id` would be the next refinement; with `sortBy=id` as default the common case is already total-ordered.
- V8's `Array#sort` is Introsort (quicksort + insertion sort + heap fallback), O(k log k) worst case — no risk of the O(n²) behaviour of naive sorts on adversarial input.

### 4.5 Pagination

```
offset = (page - 1) * limit        // classic offset/limit
page   = slice(offset, offset + limit)
totalPages = ceil(totalItems / limit)   // Math.max(..., 1)
```

- **Offset/limit chosen over cursor-based** because it is stateless, matches the assignment's "bonus pagination" wording, and works with the array store where a random-access index is free. Cursor pagination (`?afterId=`) would be the choice at scale where `slice` over large offsets degrades and concurrent inserts shift pages.
- Defensive parsing: `parseInt(...) || 1` handles absent/garbage values, then `Math.max(..., 1)` and clamping (`limit ≤ 100`) guarantee the server can never be asked for an unbounded page — an accidental DoS vector (`?limit=999999`) is closed by construction.
- `hasNext`/`hasPrev` are derived from arithmetic (`page * limit < totalItems`) rather than probing the array, so they stay correct even when the current page is empty (e.g. `page=99` → `data: []`, `hasNext: false`, `hasPrev: true`).

## 5. Validation algorithm

`validateTaskBody(body)` walks a fixed rule list and appends human-readable messages:

1. **Type check before length check** (`typeof x === "string"` guards `x.trim()` and `x.length`) — avoids a TypeError on a non-string becoming a 500 instead of a 400.
2. **Presence + non-empty** (`trim() === ""` rejected) so whitespace-only titles cannot slip through.
3. **Upper bounds** (200 / 2000 chars) to keep responses small and the 10 KB body limit coherent.
4. **Enum membership** for `status` via `VALID_STATUSES.includes(...)` — a single source of truth also used for documentation.

Result: `errors.length > 0` → **400 with `details[]`**; otherwise proceed. Boolean/optional fields are validated only when present, so a partial payload never trips on fields it did not send.

## 6. HTTP semantics

| Rule | Why |
|------|-----|
| `POST` → **201** + `Location`-free body | resource created; client can read the id from `data.id` |
| `PUT` → **200** (not 204) | full-replacement semantics, response echoes the new state so the client need not re-fetch |
| `DELETE` → **200** with deleted entity | idempotent-friendly and more useful than 204 for a demo client; repeated delete → **404** (resource state is the truth) |
| `GET` never mutates | store is only touched by POST/PUT/DELETE |
| 400 vs 404 split | 400 = the *request* is malformed (bad id syntax, failed validation); 404 = the request is well-formed but the *resource* is absent. Keeping these distinct lets clients retry correctly. |
| 500 body is generic | `console.error(err)` server-side, `{"error":"Internal server error"}` on the wire — no stack traces or internal paths leaked |

The id-parse guard (`Number.isInteger`) runs before lookup in every `:id` handler, so `/tasks/1.5` and `/tasks/abc` are 400, never a silent `NaN` lookup that would masquerade as 404.

## 7. Error handling architecture

Three layers, innermost first:

1. **Per-handler `try/catch`** → `next(err)`: catches synchronous bugs in route logic (e.g. a bad `req.body` shape) and forwards them instead of crashing the process.
2. **404 catch-all** (`app.use((req,res))`): anything unmatched after all routes → JSON 404, so no request dies with Express's default HTML error page (which would break JSON clients).
3. **Terminal error middleware** (4-arg `app.use((err, req, res, next))`): the single place that decides the wire format. It special-cases Express body-parser error *types* before the generic 500:
   - `entity.parse.failed` → 400 `Malformed JSON in request body`
   - `entity.too.large` → 413 `Request body too large`

   Handling these by `err.type` rather than by message string makes the check robust across Express/`body-parser` versions.

Because Express 5 routes are promise-aware, an async throw would also reach layer 3 automatically; the explicit `try/catch` is belt-and-braces for sync paths and keeps the `next(err)` contract obvious.

## 8. Input hardening

- `express.json({ limit: "10kb" })` — caps memory per request before any parsing work.
- Sorting field is whitelisted (§4.4).
- `limit` clamped to 1–100 (§4.5).
- No `eval`, no dynamic `require`, no user input reaches `res` unescaped (all output is JSON-serialized by `res.json`).
- Ids are coerced with `Number()` + `Number.isInteger` — no regex/`parseInt` radix surprises, and `parseInt("1abc")`-style partial parses are rejected.

## 9. Verification strategy

Verification is done by driving the running server directly (`npm start`, then curl or Postman) — no test framework, keeping the project to a single production dependency.

The manual checklist covers the full matrix:

- **Happy paths** — create (201), read list (200), read one (200), update (200), delete (200).
- **Validation** — missing/empty `title` or `description`, invalid `status` enum, non-boolean `completed` → 400 with `details[]`.
- **Not found** — unknown id on GET/PUT/DELETE, unknown route → 404.
- **Malformed input** — broken JSON body → 400; non-numeric id (`/tasks/abc`) → 400.
- **Bonus features** — pagination (`page=2&limit=2`), sorting (`sortBy=title&order=asc`), filtering (`completed=false`, `status=todo`), search (`q=client`).
- **Error handling** — 500 path never leaks a stack trace; every failure is JSON.

Sample requests for each check are listed in `API.md` §2, and a ready-to-paste curl smoke test is in `README.md`.

## 10. Trade-offs & what I would change with more time

| Decision | Trade-off | Next step at scale |
|----------|-----------|--------------------|
| In-memory array | O(n) lookup; data lost on restart | `Map` for O(1) id access, then SQLite/Redis for durability |
| Offset pagination | pages shift when items are inserted/deleted concurrently | cursor (`?afterId=`) pagination |
| No authentication (bonus skipped) | endpoints are open | Bearer-token middleware validating `Authorization` on POST/PUT/DELETE |
| Full-replacement PUT only | partial updates require sending everything | PATCH reusing `validateTaskBody(body, { partial: true })` |
| Single-file layout | grows unwieldy past ~500 lines | split into `routes/tasks.js`, `middleware/errors.js`, `store.js` |
| Sort ties broken arbitrarily | non-deterministic page order on equal keys | append `id` as a secondary sort key |

## 11. Files

| File | Purpose |
|------|---------|
| `server.js` | Express app: store, routes, validation, query pipeline, error middleware |
| `API.md` / `API.pdf` | full endpoint documentation with sample requests/responses |
| `REPORT.md` / `REPORT.pdf` | this report (source / print-ready) |
| `README.md` | quick-start, run instructions, Postman/curl guide |
| `package.json` | `npm start` script, single dependency (express 5.3.0) |
