require("dotenv").config();

const bcrypt = require("bcryptjs");
const { createStore } = require("./store");

const demoUsers = [
  { name: "Aarav Admin", email: "admin@demo.com", password: "admin123" },
  { name: "Maya Member", email: "member@demo.com", password: "member123" },
  { name: "Riya Designer", email: "designer@demo.com", password: "designer123" }
];

const dayMs = 24 * 60 * 60 * 1000;

function dateOffset(days) {
  return new Date(Date.now() + days * dayMs).toISOString().slice(0, 10);
}

async function ensureUser(store, userData) {
  const existing = await store.findUserByEmail(userData.email);
  if (existing) return existing;

  return store.createUser({
    name: userData.name,
    email: userData.email,
    passwordHash: await bcrypt.hash(userData.password, 10)
  });
}

async function ensureProject(store, ownerId, projectData) {
  const existing = (await store.listProjectsForUser(ownerId)).find((project) => project.name === projectData.name);
  if (existing) return existing;
  return store.createProject(ownerId, projectData);
}

async function ensureTask(store, projectId, creatorId, taskData) {
  const project = await store.getProjectOverview(projectId, creatorId);
  const existing = project.tasks.find((task) => task.title === taskData.title);
  if (existing) return existing;
  return store.createTask(projectId, creatorId, taskData);
}

async function seed() {
  const store = createStore();
  await store.init();

  const admin = await ensureUser(store, demoUsers[0]);
  const member = await ensureUser(store, demoUsers[1]);
  const designer = await ensureUser(store, demoUsers[2]);

  const launchProject = await ensureProject(store, admin.id, {
    name: "Website Launch",
    description: "Prepare the marketing site, content, QA, and launch checklist."
  });

  const mobileProject = await ensureProject(store, admin.id, {
    name: "Mobile App Sprint",
    description: "Track sprint tasks for onboarding, bugs, design polish, and release readiness."
  });

  await store.addProjectMember(launchProject.id, member.id, "Member");
  await store.addProjectMember(launchProject.id, designer.id, "Member");
  await store.addProjectMember(mobileProject.id, member.id, "Member");

  await ensureTask(store, launchProject.id, admin.id, {
    title: "Create landing page copy",
    description: "Write hero, features, FAQs, and final call-to-action text.",
    assigneeId: designer.id,
    dueDate: dateOffset(-1),
    status: "In Progress"
  });

  await ensureTask(store, launchProject.id, admin.id, {
    title: "Connect production analytics",
    description: "Add tracking IDs and verify events in the dashboard.",
    assigneeId: member.id,
    dueDate: dateOffset(2),
    status: "Todo"
  });

  await ensureTask(store, launchProject.id, admin.id, {
    title: "Final deployment checklist",
    description: "Confirm environment variables, smoke tests, and rollback notes.",
    assigneeId: admin.id,
    dueDate: dateOffset(4),
    status: "Done"
  });

  await ensureTask(store, mobileProject.id, admin.id, {
    title: "Fix signup validation states",
    description: "Show clear field errors for invalid name, email, and password inputs.",
    assigneeId: member.id,
    dueDate: dateOffset(1),
    status: "In Progress"
  });

  await ensureTask(store, mobileProject.id, admin.id, {
    title: "Review onboarding screens",
    description: "Check spacing, empty states, and accessibility labels before release.",
    assigneeId: admin.id,
    dueDate: dateOffset(5),
    status: "Todo"
  });

  console.log("Seed data ready.");
  console.log("Admin login: admin@demo.com / admin123");
  console.log("Member login: member@demo.com / member123");
  console.log("Designer login: designer@demo.com / designer123");
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
