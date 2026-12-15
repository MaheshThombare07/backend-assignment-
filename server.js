const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "10kb" }));

// In-memory store
let tasks = [];
let nextId = 1;

const VALID_STATUSES = ["todo", "in-progress", "done"];

// ---------- Helpers ----------
function findTask(id) {
  return tasks.find((t) => t.id === id);
}

function validateTaskBody(body, { partial = false } = {}) {
  const errors = [];

  if (!partial || body.title !== undefined) {
    if (typeof body.title !== "string" || body.title.trim() === "") {
      errors.push("title is required and must be a non-empty string");
    } else if (body.title.length > 200) {
      errors.push("title must be 200 characters or fewer");
    }
  }

  if (!partial || body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.trim() === "") {
      errors.push("description is required and must be a non-empty string");
    } else if (body.description.length > 2000) {
      errors.push("description must be 2000 characters or fewer");
    }
  }

  if (body.completed !== undefined && typeof body.completed !== "boolean") {
    errors.push("completed must be a boolean");
  }

  if (body.status !== undefined && !VALID_STATUSES.includes(body.status)) {
    errors.push(`status must be one of: ${VALID_STATUSES.join(", ")}`);
  }

  return errors;
}

function parsePagination(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limitRaw = parseInt(query.limit, 10) || 10;
  const limit = Math.min(Math.max(limitRaw, 1), 100);
  return { page, limit };
}

// ---------- Routes ----------
app.get("/tasks", (req, res) => {
  let result = [...tasks];

  // Filtering
  if (req.query.status) {
    result = result.filter((t) => t.status === req.query.status);
  }
  if (req.query.completed !== undefined) {
    const completed = req.query.completed === "true";
    result = result.filter((t) => t.completed === completed);
  }
  if (req.query.q) {
    const q = String(req.query.q).toLowerCase();
    result = result.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }

  // Sorting
  const sortField = req.query.sortBy || "id";
  const order = req.query.order === "desc" ? -1 : 1;
  const allowedSorts = ["id", "title", "status", "createdAt", "updatedAt"];
  const field = allowedSorts.includes(sortField) ? sortField : "id";
  result.sort((a, b) => {
    const av = a[field];
    const bv = b[field];
    if (av < bv) return -1 * order;
    if (av > bv) return 1 * order;
    return 0;
  });

  // Pagination
  const { page, limit } = parsePagination(req.query);
  const total = result.length;
  const items = result.slice((page - 1) * limit, page * limit);

  res.json({
    data: items,
    pagination: {
      page,
      limit,
      totalItems: total,
      totalPages: Math.max(Math.ceil(total / limit), 1),
      hasNext: page * limit < total,
      hasPrev: page > 1,
    },
  });
});

app.get("/tasks/:id", (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: "id must be an integer" });
    }
    const task = findTask(id);
    if (!task) {
      return res.status(404).json({ error: `Task with id ${id} not found` });
    }
    res.json({ data: task });
  } catch (err) {
    next(err);
  }
});

app.post("/tasks", (req, res, next) => {
  try {
    const errors = validateTaskBody(req.body || {});
    if (errors.length) {
      return res.status(400).json({ error: "Validation failed", details: errors });
    }

    const now = new Date().toISOString();
    const task = {
      id: nextId++,
      title: req.body.title.trim(),
      description: req.body.description.trim(),
      completed: typeof req.body.completed === "boolean" ? req.body.completed : false,
      status: req.body.status || (req.body.completed ? "done" : "todo"),
      createdAt: now,
      updatedAt: now,
    };

    tasks.push(task);
    res.status(201).json({ data: task });
  } catch (err) {
    next(err);
  }
});

app.put("/tasks/:id", (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: "id must be an integer" });
    }
    const task = findTask(id);
    if (!task) {
      return res.status(404).json({ error: `Task with id ${id} not found` });
    }

    const errors = validateTaskBody(req.body || {});
    if (errors.length) {
      return res.status(400).json({ error: "Validation failed", details: errors });
    }

    task.title = req.body.title.trim();
    task.description = req.body.description.trim();
    if (typeof req.body.completed === "boolean") {
      task.completed = req.body.completed;
      if (req.body.completed) task.status = "done";
      else if (task.status === "done") task.status = "todo";
    }
    if (req.body.status) task.status = req.body.status;
    task.updatedAt = new Date().toISOString();

    res.json({ data: task });
  } catch (err) {
    next(err);
  }
});

app.delete("/tasks/:id", (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: "id must be an integer" });
    }
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return res.status(404).json({ error: `Task with id ${id} not found` });
    }
    const [deleted] = tasks.splice(index, 1);
    res.json({ data: deleted, message: "Task deleted" });
  } catch (err) {
    next(err);
  }
});

// 404 for unknown routes
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.originalUrl} not found` });
});

// Central error handler
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON in request body" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large" });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const server = app.listen(PORT, () => {
  console.log(`Task API running at http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

module.exports = app;
