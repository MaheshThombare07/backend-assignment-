# Task API

A simple RESTful API for managing tasks (to-do items) built with Node.js and Express. Data is stored **in memory** (resets on restart).

## Requirements

- Node.js 18+ (24 recommended)
- npm

## Documentation (PDF)

| File | Contents |
|------|----------|
| **`API.pdf`** | Full API reference — endpoints, sample requests/responses, error contract, usage |
| **`REPORT.pdf`** | Approach & algorithm report — design decisions, complexity analysis, trade-offs |

Editable sources: `API.md`, `REPORT.md` (the PDFs are their print-ready renders).

## Run locally

```bash
npm install
npm start
```

The API starts at `http://localhost:3000` (change port with `PORT` env var: `$env:PORT=8080; npm start`).

## Task object

```json
{
  "id": 1,
  "title": "Buy milk",
  "description": "2% organic",
  "completed": false,
  "status": "todo",
  "createdAt": "2026-12-15T10:00:00.000Z",
  "updatedAt": "2026-12-15T10:00:00.000Z"
}
```

- `title` (string, required, ≤200 chars)
- `description` (string, required, ≤2000 chars)
- `completed` (boolean, optional, default `false`)
- `status` (optional): `todo` | `in-progress` | `done` (auto-set to `done` when `completed: true`)

## Endpoints

| Method | Path         | Description                        | Success | Errors |
|--------|--------------|------------------------------------|---------|--------|
| GET    | `/tasks`     | List all tasks (filter/sort/page)  | 200     | –      |
| GET    | `/tasks/:id` | Get one task                       | 200     | 400, 404 |
| POST   | `/tasks`     | Create a task                      | 201     | 400 |
| PUT    | `/tasks/:id` | Replace a task                     | 200     | 400, 404 |
| DELETE | `/tasks/:id` | Delete a task                      | 200     | 400, 404 |

### 1. `GET /tasks` — list tasks

Query parameters (all optional):

- **Pagination:** `page` (default 1), `limit` (default 10, max 100)
- **Filter:** `status=todo|in-progress|done`, `completed=true|false`, `q=<search text in title/description>`
- **Sort:** `sortBy=id|title|status|createdAt|updatedAt`, `order=asc|desc`

```bash
curl http://localhost:3000/tasks
curl "http://localhost:3000/tasks?page=1&limit=2&sortBy=title&order=asc"
curl "http://localhost:3000/tasks?status=todo&completed=false&q=milk"
```

Response `200`:

```json
{
  "data": [
    {
      "id": 1,
      "title": "Buy milk",
      "description": "2% organic",
      "completed": false,
      "status": "todo",
      "createdAt": "2026-12-15T10:00:00.000Z",
      "updatedAt": "2026-12-15T10:00:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "totalItems": 1,
    "totalPages": 1,
    "hasNext": false,
    "hasPrev": false
  }
}
```

### 2. `GET /tasks/:id` — get one task

```bash
curl http://localhost:3000/tasks/1
```

- `200` → `{"data": {...}}`
- `400` → `{"error": "id must be an integer"}` (e.g. `/tasks/abc`)
- `404` → `{"error": "Task with id 999 not found"}`

### 3. `POST /tasks` — create a task

```bash
curl -X POST http://localhost:3000/tasks \
  -H "Content-Type: application/json" \
  -d "{\"title\": \"Buy milk\", \"description\": \"2% organic\"}"
```

Response `201`:

```json
{
  "data": {
    "id": 1,
    "title": "Buy milk",
    "description": "2% organic",
    "completed": false,
    "status": "todo",
    "createdAt": "2026-12-15T10:00:00.000Z",
    "updatedAt": "2026-12-15T10:00:00.000Z"
  }
}
```

Validation failure `400`:

```json
{
  "error": "Validation failed",
  "details": [
    "title is required and must be a non-empty string",
    "description is required and must be a non-empty string"
  ]
}
```

Malformed JSON body → `400 {"error": "Malformed JSON in request body"}`.

### 4. `PUT /tasks/:id` — update a task

Full replace: `title` and `description` are required; `completed` / `status` optional.

```bash
curl -X PUT http://localhost:3000/tasks/1 \
  -H "Content-Type: application/json" \
  -d "{\"title\": \"Buy oat milk\", \"description\": \"barista edition\", \"completed\": true}"
```

Response `200` → `{"data": {...updated task...}}`; also sets `status: "done"` and refreshes `updatedAt`.

Errors: `400` (bad id or validation), `404` (task not found).

### 5. `DELETE /tasks/:id` — delete a task

```bash
curl -X DELETE http://localhost:3000/tasks/1
```

Response `200`:

```json
{ "data": { "id": 1, "...": "..." }, "message": "Task deleted" }
```

Errors: `400` (bad id), `404` (already gone).

## Error handling

| Status | Meaning | Example |
|--------|---------|---------|
| 400 | Bad request / validation | missing `title`, malformed JSON, non-numeric id |
| 404 | Not found | unknown id or route |
| 413 | Payload too large | body > 10kb |
| 500 | Unexpected server error | logged to console, returns `{"error": "Internal server error"}` |

All errors are returned as JSON: `{"error": "..."}` with optional `"details": [...]`.

## Verifying the API (Postman / curl)

Quick smoke test with curl:

```bash
# 1. Create
curl -X POST http://localhost:3000/tasks -H "Content-Type: application/json" \
  -d "{\"title\":\"Buy milk\",\"description\":\"2% organic\"}"
# 2. Read list
curl http://localhost:3000/tasks
# 3. Read one
curl http://localhost:3000/tasks/1
# 4. Update
curl -X PUT http://localhost:3000/tasks/1 -H "Content-Type: application/json" \
  -d "{\"title\":\"Buy oat milk\",\"description\":\"barista edition\",\"completed\":true}"
# 5. Delete
curl -X DELETE http://localhost:3000/tasks/1
```

With Postman:

1. Start the API (`npm start`).
2. Create a new request, set method + URL (e.g. `POST` → `http://localhost:3000/tasks`).
3. Under **Body → raw → JSON**, paste:
   ```json
   { "title": "Buy milk", "description": "2% organic" }
   ```
4. Send, then exercise `GET /tasks`, `GET /tasks/1`, `PUT /tasks/1`, `DELETE /tasks/1`.

> **Windows note:** PowerShell aliases `curl` to `Invoke-WebRequest`, so use `curl.exe` in the examples above (or `Invoke-RestMethod -Method Post -Uri http://localhost:3000/tasks -ContentType application/json -Body '{"title":"Buy milk","description":"2% organic"}'`).

## Project layout

```
server.js                 # Express app: routes, validation, in-memory store, error handlers
API.md / API.pdf          # API reference (source / print-ready)
README.md                 # quick-start, run instructions, Postman/curl guide
REPORT.md / REPORT.pdf    # Approach & algorithm report (source / print-ready)
package.json
```
