require("dotenv").config();

const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { z } = require("zod");
const path = require("path");
const { createStore } = require("./store");

const app = express();
const store = createStore();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-before-deploy";
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(120)
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1)
});

const projectSchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().max(800).optional().default("")
});

const inviteSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(["Admin", "Member"]).default("Member")
});

const taskSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(1000).optional().default(""),
  assigneeId: z.coerce.number().int().positive(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["Todo", "In Progress", "Done"]).default("Todo")
});

const statusSchema = z.object({
  status: z.enum(["Todo", "In Progress", "Done"])
});

function signToken(user) {
  return jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: "7d" });
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, createdAt: user.created_at || user.createdAt };
}

function validate(schema, source = "body") {
  return (req, res, next) => {
    const parsed = schema.safeParse(req[source]);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Validation failed",
        errors: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
      });
    }
    req.validated = parsed.data;
    next();
  };
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ message: "Authentication required" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await store.findUserById(payload.id);
    if (!user) return res.status(401).json({ message: "Invalid session" });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: "Invalid or expired token" });
  }
}

async function requireProjectRole(req, res, next) {
  const projectId = Number(req.params.projectId);
  if (!Number.isInteger(projectId)) return res.status(400).json({ message: "Invalid project id" });

  const membership = await store.getMembership(projectId, req.user.id);
  if (!membership) return res.status(403).json({ message: "You are not a member of this project" });

  req.projectId = projectId;
  req.membership = membership;
  next();
}

function requireAdmin(req, res, next) {
  if (req.membership.role !== "Admin") {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, database: store.kind });
});

app.post("/api/auth/signup", validate(signupSchema), async (req, res, next) => {
  try {
    const existing = await store.findUserByEmail(req.validated.email);
    if (existing) return res.status(409).json({ message: "Email is already registered" });

    const passwordHash = await bcrypt.hash(req.validated.password, 10);
    const user = await store.createUser({ ...req.validated, passwordHash });
    res.status(201).json({ user: publicUser(user), token: signToken(user) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", validate(loginSchema), async (req, res, next) => {
  try {
    const user = await store.findUserByEmail(req.validated.email);
    if (!user) return res.status(401).json({ message: "Invalid email or password" });

    const ok = await bcrypt.compare(req.validated.password, user.password_hash || user.passwordHash);
    if (!ok) return res.status(401).json({ message: "Invalid email or password" });

    res.json({ user: publicUser(user), token: signToken(user) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/me", requireAuth, async (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.get("/api/projects", requireAuth, async (req, res, next) => {
  try {
    res.json({ projects: await store.listProjectsForUser(req.user.id) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/projects", requireAuth, validate(projectSchema), async (req, res, next) => {
  try {
    const project = await store.createProject(req.user.id, req.validated);
    res.status(201).json({ project });
  } catch (error) {
    next(error);
  }
});

app.get("/api/projects/:projectId", requireAuth, requireProjectRole, async (req, res, next) => {
  try {
    const project = await store.getProjectOverview(req.projectId, req.user.id);
    res.json({ project });
  } catch (error) {
    next(error);
  }
});

app.post("/api/projects/:projectId/members", requireAuth, requireProjectRole, requireAdmin, validate(inviteSchema), async (req, res, next) => {
  try {
    const invited = await store.findUserByEmail(req.validated.email);
    if (!invited) return res.status(404).json({ message: "User must sign up before they can be added" });

    const member = await store.addProjectMember(req.projectId, invited.id, req.validated.role);
    res.status(201).json({ member });
  } catch (error) {
    next(error);
  }
});

app.post("/api/projects/:projectId/tasks", requireAuth, requireProjectRole, requireAdmin, validate(taskSchema), async (req, res, next) => {
  try {
    const assigneeMembership = await store.getMembership(req.projectId, req.validated.assigneeId);
    if (!assigneeMembership) return res.status(400).json({ message: "Assignee must belong to this project" });

    const task = await store.createTask(req.projectId, req.user.id, req.validated);
    res.status(201).json({ task });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/projects/:projectId/tasks/:taskId/status", requireAuth, requireProjectRole, validate(statusSchema), async (req, res, next) => {
  try {
    const task = await store.findTask(req.projectId, Number(req.params.taskId));
    if (!task) return res.status(404).json({ message: "Task not found" });

    const assigneeId = task.assignee_id || task.assigneeId;
    if (req.membership.role !== "Admin" && assigneeId !== req.user.id) {
      return res.status(403).json({ message: "Only admins or the assignee can update this task" });
    }

    res.json({ task: await store.updateTaskStatus(req.projectId, Number(req.params.taskId), req.validated.status) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/dashboard", requireAuth, async (req, res, next) => {
  try {
    res.json({ dashboard: await store.getDashboard(req.user.id) });
  } catch (error) {
    next(error);
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: "Something went wrong" });
});

store.init().then(() => {
  const server = app.listen(PORT, () => {
    console.log(`Team Task Manager running on http://localhost:${PORT}`);
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is already in use. Stop the existing server or run with a different PORT.`);
      console.error(`PowerShell: Get-NetTCPConnection -LocalPort ${PORT} | Select-Object OwningProcess`);
      console.error("Then stop it with: Stop-Process -Id <OwningProcess> -Force");
      process.exit(1);
    }
    throw error;
  });
});
