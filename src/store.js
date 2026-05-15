const fs = require("fs/promises");
const path = require("path");
const { Pool } = require("pg");

function nowIso() {
  return new Date().toISOString();
}

function isOverdue(task) {
  const status = task.status;
  const dueDate = task.due_date || task.dueDate;
  return status !== "Done" && dueDate < new Date().toISOString().slice(0, 10);
}

class JsonStore {
  constructor() {
    this.kind = "json-dev";
    this.file = path.join(__dirname, "..", "data", "db.json");
    this.db = { users: [], projects: [], members: [], tasks: [] };
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      this.db = JSON.parse(await fs.readFile(this.file, "utf8"));
    } catch {
      await this.save();
    }
  }

  async save() {
    await fs.writeFile(this.file, JSON.stringify(this.db, null, 2));
  }

  nextId(collection) {
    return Math.max(0, ...this.db[collection].map((item) => item.id)) + 1;
  }

  async findUserByEmail(email) {
    return this.db.users.find((user) => user.email.toLowerCase() === email.toLowerCase()) || null;
  }

  async findUserById(id) {
    return this.db.users.find((user) => user.id === Number(id)) || null;
  }

  async createUser({ name, email, passwordHash }) {
    const user = { id: this.nextId("users"), name, email: email.toLowerCase(), passwordHash, createdAt: nowIso() };
    this.db.users.push(user);
    await this.save();
    return user;
  }

  async createProject(ownerId, { name, description }) {
    const project = { id: this.nextId("projects"), name, description, ownerId, createdAt: nowIso() };
    this.db.projects.push(project);
    this.db.members.push({ id: this.nextId("members"), projectId: project.id, userId: ownerId, role: "Admin", createdAt: nowIso() });
    await this.save();
    return { ...project, role: "Admin", memberCount: 1, taskCount: 0, doneCount: 0 };
  }

  async listProjectsForUser(userId) {
    return this.db.members
      .filter((member) => member.userId === userId)
      .map((member) => {
        const project = this.db.projects.find((item) => item.id === member.projectId);
        const tasks = this.db.tasks.filter((task) => task.projectId === project.id);
        return { ...project, role: member.role, memberCount: this.db.members.filter((item) => item.projectId === project.id).length, taskCount: tasks.length, doneCount: tasks.filter((task) => task.status === "Done").length };
      });
  }

  async getMembership(projectId, userId) {
    return this.db.members.find((member) => member.projectId === projectId && member.userId === Number(userId)) || null;
  }

  async addProjectMember(projectId, userId, role) {
    const existing = await this.getMembership(projectId, userId);
    if (existing) {
      existing.role = role;
      await this.save();
      return this.decorateMember(existing);
    }
    const member = { id: this.nextId("members"), projectId, userId, role, createdAt: nowIso() };
    this.db.members.push(member);
    await this.save();
    return this.decorateMember(member);
  }

  decorateMember(member) {
    const user = this.db.users.find((item) => item.id === member.userId);
    return { id: member.id, userId: member.userId, name: user.name, email: user.email, role: member.role };
  }

  async getProjectOverview(projectId) {
    const project = this.db.projects.find((item) => item.id === projectId);
    const members = this.db.members.filter((member) => member.projectId === projectId).map((member) => this.decorateMember(member));
    const tasks = this.db.tasks.filter((task) => task.projectId === projectId).map((task) => this.decorateTask(task));
    return { ...project, members, tasks };
  }

  decorateTask(task) {
    const assignee = this.db.users.find((user) => user.id === task.assigneeId);
    const creator = this.db.users.find((user) => user.id === task.createdBy);
    return { ...task, assigneeName: assignee?.name || "Unknown", creatorName: creator?.name || "Unknown", overdue: isOverdue(task) };
  }

  async createTask(projectId, creatorId, data) {
    const task = { id: this.nextId("tasks"), projectId, createdBy: creatorId, assigneeId: data.assigneeId, title: data.title, description: data.description, dueDate: data.dueDate, status: data.status, createdAt: nowIso() };
    this.db.tasks.push(task);
    await this.save();
    return this.decorateTask(task);
  }

  async findTask(projectId, taskId) {
    return this.db.tasks.find((task) => task.projectId === projectId && task.id === taskId) || null;
  }

  async updateTaskStatus(projectId, taskId, status) {
    const task = await this.findTask(projectId, taskId);
    task.status = status;
    await this.save();
    return this.decorateTask(task);
  }

  async getDashboard(userId) {
    const projectIds = this.db.members.filter((member) => member.userId === userId).map((member) => member.projectId);
    const tasks = this.db.tasks.filter((task) => projectIds.includes(task.projectId) && (task.assigneeId === userId || this.db.members.find((member) => member.projectId === task.projectId && member.userId === userId)?.role === "Admin"));
    return summarizeDashboard(tasks.map((task) => this.decorateTask(task)), projectIds.length);
  }
}

class PostgresStore {
  constructor() {
    this.kind = "postgres";
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("railway.internal") ? false : { rejectUnauthorized: false }
    });
  }

  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name VARCHAR(80) NOT NULL,
        email VARCHAR(160) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS project_members (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL CHECK (role IN ('Admin', 'Member')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(project_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        created_by INTEGER NOT NULL REFERENCES users(id),
        assignee_id INTEGER NOT NULL REFERENCES users(id),
        title VARCHAR(160) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        due_date DATE NOT NULL,
        status VARCHAR(20) NOT NULL CHECK (status IN ('Todo', 'In Progress', 'Done')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  async findUserByEmail(email) {
    const result = await this.pool.query("SELECT * FROM users WHERE lower(email) = lower($1)", [email]);
    return result.rows[0] || null;
  }

  async findUserById(id) {
    const result = await this.pool.query("SELECT * FROM users WHERE id = $1", [id]);
    return result.rows[0] || null;
  }

  async createUser({ name, email, passwordHash }) {
    const result = await this.pool.query("INSERT INTO users (name, email, password_hash) VALUES ($1, lower($2), $3) RETURNING *", [name, email, passwordHash]);
    return result.rows[0];
  }

  async createProject(ownerId, { name, description }) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const project = (await client.query("INSERT INTO projects (name, description, owner_id) VALUES ($1, $2, $3) RETURNING *", [name, description, ownerId])).rows[0];
      await client.query("INSERT INTO project_members (project_id, user_id, role) VALUES ($1, $2, 'Admin')", [project.id, ownerId]);
      await client.query("COMMIT");
      return { ...camelProject(project), role: "Admin", memberCount: 1, taskCount: 0, doneCount: 0 };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listProjectsForUser(userId) {
    const result = await this.pool.query(`
      SELECT p.*, pm.role, COUNT(DISTINCT all_pm.id)::int AS "memberCount",
        COUNT(DISTINCT t.id)::int AS "taskCount",
        COUNT(DISTINCT CASE WHEN t.status = 'Done' THEN t.id END)::int AS "doneCount"
      FROM projects p
      JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
      LEFT JOIN project_members all_pm ON all_pm.project_id = p.id
      LEFT JOIN tasks t ON t.project_id = p.id
      GROUP BY p.id, pm.role
      ORDER BY p.created_at DESC
    `, [userId]);
    return result.rows.map((row) => ({ ...camelProject(row), role: row.role, memberCount: row.memberCount, taskCount: row.taskCount, doneCount: row.doneCount }));
  }

  async getMembership(projectId, userId) {
    const result = await this.pool.query("SELECT * FROM project_members WHERE project_id = $1 AND user_id = $2", [projectId, userId]);
    return result.rows[0] || null;
  }

  async addProjectMember(projectId, userId, role) {
    const result = await this.pool.query(`
      INSERT INTO project_members (project_id, user_id, role)
      VALUES ($1, $2, $3)
      ON CONFLICT (project_id, user_id) DO UPDATE SET role = EXCLUDED.role
      RETURNING id, project_id, user_id, role
    `, [projectId, userId, role]);
    return this.decorateMember(result.rows[0]);
  }

  async decorateMember(member) {
    const user = await this.findUserById(member.user_id);
    return { id: member.id, userId: member.user_id, name: user.name, email: user.email, role: member.role };
  }

  async getProjectOverview(projectId) {
    const project = (await this.pool.query("SELECT * FROM projects WHERE id = $1", [projectId])).rows[0];
    const members = (await this.pool.query(`
      SELECT pm.id, pm.user_id AS "userId", u.name, u.email, pm.role
      FROM project_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id = $1 ORDER BY pm.role, u.name
    `, [projectId])).rows;
    const tasks = (await this.pool.query(`
      SELECT t.id, t.project_id AS "projectId", t.created_by AS "createdBy", t.assignee_id AS "assigneeId",
        t.title, t.description, to_char(t.due_date, 'YYYY-MM-DD') AS "dueDate", t.status, t.created_at AS "createdAt",
        assignee.name AS "assigneeName", creator.name AS "creatorName"
      FROM tasks t
      JOIN users assignee ON assignee.id = t.assignee_id
      JOIN users creator ON creator.id = t.created_by
      WHERE t.project_id = $1
      ORDER BY t.due_date ASC, t.id DESC
    `, [projectId])).rows.map((task) => ({ ...task, overdue: isOverdue(task) }));
    return { ...camelProject(project), members, tasks };
  }

  async createTask(projectId, creatorId, data) {
    const result = await this.pool.query(`
      INSERT INTO tasks (project_id, created_by, assignee_id, title, description, due_date, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
    `, [projectId, creatorId, data.assigneeId, data.title, data.description, data.dueDate, data.status]);
    return (await this.getProjectOverview(projectId)).tasks.find((task) => task.id === result.rows[0].id);
  }

  async findTask(projectId, taskId) {
    const result = await this.pool.query("SELECT * FROM tasks WHERE project_id = $1 AND id = $2", [projectId, taskId]);
    return result.rows[0] || null;
  }

  async updateTaskStatus(projectId, taskId, status) {
    await this.pool.query("UPDATE tasks SET status = $1 WHERE project_id = $2 AND id = $3", [status, projectId, taskId]);
    return (await this.getProjectOverview(projectId)).tasks.find((task) => task.id === taskId);
  }

  async getDashboard(userId) {
    const projects = await this.listProjectsForUser(userId);
    const result = await this.pool.query(`
      SELECT t.id, t.project_id AS "projectId", t.assignee_id AS "assigneeId", t.title, t.description,
        to_char(t.due_date, 'YYYY-MM-DD') AS "dueDate", t.status, p.name AS "projectName", u.name AS "assigneeName"
      FROM tasks t
      JOIN projects p ON p.id = t.project_id
      JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
      JOIN users u ON u.id = t.assignee_id
      WHERE pm.role = 'Admin' OR t.assignee_id = $1
      ORDER BY t.due_date ASC
    `, [userId]);
    return summarizeDashboard(result.rows.map((task) => ({ ...task, overdue: isOverdue(task) })), projects.length);
  }
}

function camelProject(project) {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    ownerId: project.owner_id,
    createdAt: project.created_at
  };
}

function summarizeDashboard(tasks, projectCount) {
  const statusCounts = { Todo: 0, "In Progress": 0, Done: 0 };
  tasks.forEach((task) => { statusCounts[task.status] += 1; });
  return {
    projectCount,
    taskCount: tasks.length,
    overdueCount: tasks.filter(isOverdue).length,
    statusCounts,
    upcoming: tasks.filter((task) => task.status !== "Done").slice(0, 6)
  };
}

function createStore() {
  return process.env.DATABASE_URL ? new PostgresStore() : new JsonStore();
}

module.exports = { createStore };
