# Task API — Documentation

Base URL: `http://localhost:3000` (configurable via `PORT`)

All request/response bodies are JSON. Send `Content-Type: application/json` on POST/PUT.

---

## 1. Resource model

```json
{
  "id": 1,
  "title": "Buy milk",
  "description": "2% organic",
  "completed": false,
  "status": "todo",
  "createdAt": "2026-12-15T13:53:45.724Z",
  "updatedAt": "2026-12-15T13:53:45.724Z"
}
```

| Field         | Type    | Required | Constraints / Default |
|---------------|---------|----------|-----------------------|
| `id`          | integer | server   | auto-increment, unique, immutable |
| `title`       | string  | yes      | non-empty, ≤ 200 chars |
| `description` | string  | yes      | non-empty, ≤ 2000 chars |
| `completed`   | boolean | no       | default `false` |
| `status`      | string  | no       | `todo` \| `in-progress` \| `done`; default derived from `completed` |
| `createdAt`   | ISO-8601 | server  | set on creation |
| `updatedAt`   | ISO-8601 | server  | refreshed on every update |

Invariant: `completed === true` ⇒ `status === "done"` (enforced on write).

---

## 2. Endpoints

### 2.1 `GET /tasks`

Retrieves the task collection with filtering, sorting and pagination.

| Query param    | Values                              | Default | Notes |
|----------------|-------------------------------------|---------|-------|
| `page`         | integer ≥ 1                         | 1       | invalid/negative → clamped to 1 |
| `limit`        | integer 1–100                       | 10      | capped at 100 |
| `status`       | `todo`, `in-progress`, `done`       | –       | exact match |
| `completed`    | `true`, `false`                     | –       | exact match |
| `q`            | any text                            | –       | case-insensitive substring of `title` **or** `description` |
| `sortBy`       | `id`, `title`, `status`, `createdAt`, `updatedAt` | `id` | unknown field → falls back to `id` |
| `order`        | `asc`, `desc`                       | `asc`   | |

**Request**

```bash
curl "http://localhost:3000/tasks?page=1&limit=2&sortBy=title&order=asc&status=todo&q=milk"
```

**Response — 200 OK**

```json
{
  "data": [
    {
      "id": 1,
      "title": "Buy milk",
      "description": "2% organic",
      "completed": false,
      "status": "todo",
      "createdAt": "2026-12-15T13:53:45.724Z",
      "updatedAt": "2026-12-15T13:53:45.724Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 2,
    "totalItems": 1,
    "totalPages": 1,
    "hasNext": false,
    "hasPrev": false
  }
}
```

Pipeline order: **filter → sort → paginate** (see REPORT.md §4.2).

---

### 2.2 `GET /tasks/:id`

**Request**

```bash
curl http://localhost:3000/tasks/1
```

**Response — 200 OK**

```json
{ "data": { "id": 1, "title": "Buy milk", "description": "2% organic", "completed": false, "status": "todo", "createdAt": "2026-12-15T13:53:45.724Z", "updatedAt": "2026-12-15T13:53:45.724Z" } }
```

**Errors**

| Status | Body | When |
|--------|------|------|
| 400 | `{"error":"id must be an integer"}` | `/tasks/abc`, `/tasks/1.5` |
| 404 | `{"error":"Task with id 999 not found"}` | unknown id |

---

### 2.3 `POST /tasks`

**Request**

```bash
curl -X POST http://localhost:3000/tasks \
  -H "Content-Type: application/json" \
  -d '{"title":"Buy milk","description":"2% organic"}'
```

Optional body fields: `completed` (boolean), `status` (enum).

**Response — 201 Created**

```json
{
  "data": {
    "id": 1,
    "title": "Buy milk",
    "description": "2% organic",
    "completed": false,
    "status": "todo",
    "createdAt": "2026-12-15T13:53:45.724Z",
    "updatedAt": "2026-12-15T13:53:45.724Z"
  }
}
```

**Errors**

```json
// 400 Bad Request — validation
{
  "error": "Validation failed",
  "details": [
    "title is required and must be a non-empty string",
    "description is required and must be a non-empty string"
  ]
}
```

```json
// 400 Bad Request — unparsable body
{ "error": "Malformed JSON in request body" }
```

```json
// 413 Payload too large (body > 10 KB)
{ "error": "Request body too large" }
```

---

### 2.4 `PUT /tasks/:id`

Full replacement: `title` and `description` are **required** on every update.

**Request**

```bash
curl -X PUT http://localhost:3000/tasks/1 \
  -H "Content-Type: application/json" \
  -d '{"title":"Buy oat milk","description":"barista edition","completed":true}'
```

**Response — 200 OK**

```json
{
  "data": {
    "id": 1,
    "title": "Buy oat milk",
    "description": "barista edition",
    "completed": true,
    "status": "done",
    "createdAt": "2026-12-15T13:53:45.724Z",
    "updatedAt": "2026-12-15T13:54:10.120Z"
  }
}
```

Side effects: `updatedAt` refreshed; `completed: true` forces `status: "done"`; `completed: false` demotes a `done` task back to `todo`.

**Errors:** `400` (invalid id or validation), `404` (not found), `413`, `500`.

---

### 2.5 `DELETE /tasks/:id`

**Request**

```bash
curl -X DELETE http://localhost:3000/tasks/1
```

**Response — 200 OK**

```json
{ "data": { "id": 1, "title": "Buy oat milk", "...": "..." }, "message": "Task deleted" }
```

**Errors:** `400` (invalid id), `404` (not found / already deleted).

---

## 3. Error contract

Every failure returns JSON with a top-level `error` string; validation failures add a `details` array.

| Status | Meaning | Examples |
|--------|---------|----------|
| 400 | Client error in request | missing/empty `title`, invalid enum, non-numeric id, malformed JSON |
| 404 | Resource or route not found | unknown id, unknown path |
| 413 | Body exceeds 10 KB limit | oversized payload |
| 500 | Unhandled server exception | logged via `console.error`, body is generic (no stack leakage) |

Unknown routes: `{"error":"Route GET /nope not found"}`.

---

## 4. Running locally

```bash
npm install     # install express
npm start       # http://localhost:3000  (PORT=8080 npm start to change port)
```

### Postman

1. `npm start`.
2. New request → `POST` → `http://localhost:3000/tasks`.
3. Body → *raw* → *JSON*:
   ```json
   { "title": "Buy milk", "description": "2% organic" }
   ```
4. Send, then chain `GET /tasks`, `GET /tasks/1`, `PUT /tasks/1`, `DELETE /tasks/1`.

### PowerShell note

`curl` is aliased to `Invoke-WebRequest` in PowerShell — use `curl.exe`, or:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/tasks `
  -ContentType application/json `
  -Body '{"title":"Buy milk","description":"2% organic"}'
```

---

## 5. Status code summary

| Code | Endpoint(s) | Condition |
|------|-------------|-----------|
| 200 | GET list, GET one, PUT, DELETE | success |
| 201 | POST | resource created |
| 400 | all | validation / bad id / malformed JSON |
| 404 | GET one, PUT, DELETE, unknown route | not found |
| 413 | POST, PUT | body > 10 KB |
| 500 | all | unexpected error |
