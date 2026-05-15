const state = {
  token: localStorage.getItem("ttm_token"),
  user: JSON.parse(localStorage.getItem("ttm_user") || "null"),
  projects: [],
  selectedProjectId: null,
  selectedProject: null
};

const $ = (selector) => document.querySelector(selector);

const els = {
  authView: $("#authView"),
  appView: $("#appView"),
  loginTab: $("#loginTab"),
  signupTab: $("#signupTab"),
  loginForm: $("#loginForm"),
  signupForm: $("#signupForm"),
  authMessage: $("#authMessage"),
  currentUser: $("#currentUser"),
  logoutButton: $("#logoutButton"),
  metrics: $("#metrics"),
  projectForm: $("#projectForm"),
  projectList: $("#projectList"),
  emptyState: $("#emptyState"),
  projectView: $("#projectView"),
  projectRole: $("#projectRole"),
  projectTitle: $("#projectTitle"),
  projectDescription: $("#projectDescription"),
  memberForm: $("#memberForm"),
  memberList: $("#memberList"),
  taskForm: $("#taskForm"),
  taskBoard: $("#taskBoard"),
  toast: $("#toast")
};

function setAuthMode(mode) {
  const isLogin = mode === "login";
  els.loginTab.classList.toggle("active", isLogin);
  els.signupTab.classList.toggle("active", !isLogin);
  els.loginForm.classList.toggle("hidden", !isLogin);
  els.signupForm.classList.toggle("hidden", isLogin);
  els.authMessage.textContent = "";
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

function saveSession({ user, token }) {
  state.user = user;
  state.token = token;
  localStorage.setItem("ttm_user", JSON.stringify(user));
  localStorage.setItem("ttm_token", token);
}

function clearSession() {
  state.user = null;
  state.token = null;
  state.projects = [];
  state.selectedProject = null;
  state.selectedProjectId = null;
  localStorage.removeItem("ttm_user");
  localStorage.removeItem("ttm_token");
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  window.setTimeout(() => els.toast.classList.remove("show"), 2600);
}

function renderShell() {
  const authed = Boolean(state.token && state.user);
  els.authView.classList.toggle("hidden", authed);
  els.appView.classList.toggle("hidden", !authed);
  if (authed) els.currentUser.textContent = `${state.user.name} (${state.user.email})`;
}

function renderMetrics(dashboard) {
  const cards = [
    ["Projects", dashboard.projectCount],
    ["Visible tasks", dashboard.taskCount],
    ["Overdue", dashboard.overdueCount],
    ["Done", dashboard.statusCounts.Done]
  ];
  els.metrics.innerHTML = cards.map(([label, value]) => `
    <article class="metric">
      <span>${label}</span>
      <strong>${value}</strong>
    </article>
  `).join("");
}

function renderProjects() {
  els.projectList.innerHTML = state.projects.map((project) => {
    const pct = project.taskCount ? Math.round((project.doneCount / project.taskCount) * 100) : 0;
    return `
      <button class="project-item ${project.id === state.selectedProjectId ? "active" : ""}" data-project-id="${project.id}" type="button">
        <strong>${escapeHtml(project.name)}</strong>
        <span>${project.role} · ${project.memberCount} members · ${pct}% done</span>
      </button>
    `;
  }).join("");
}

function renderProject() {
  const project = state.selectedProject;
  els.emptyState.classList.toggle("hidden", Boolean(project));
  els.projectView.classList.toggle("hidden", !project);
  if (!project) return;

  const currentMembership = project.members.find((member) => member.userId === state.user.id);
  const isAdmin = currentMembership?.role === "Admin";

  els.projectRole.textContent = `${currentMembership?.role || "Member"} access`;
  els.projectTitle.textContent = project.name;
  els.projectDescription.textContent = project.description || "No description yet.";

  els.memberForm.classList.toggle("hidden", !isAdmin);
  els.taskForm.classList.toggle("hidden", !isAdmin);

  els.memberList.innerHTML = project.members.map((member) => `
    <div class="member">
      <div>
        <strong>${escapeHtml(member.name)}</strong>
        <span>${escapeHtml(member.email)}</span>
      </div>
      <span class="badge">${member.role}</span>
    </div>
  `).join("");

  const assigneeSelect = els.taskForm.elements.assigneeId;
  assigneeSelect.innerHTML = project.members.map((member) => `<option value="${member.userId}">${escapeHtml(member.name)}</option>`).join("");

  renderTasks(project.tasks, isAdmin);
}

function renderTasks(tasks, isAdmin) {
  const statuses = ["Todo", "In Progress", "Done"];
  els.taskBoard.innerHTML = statuses.map((status) => {
    const cards = tasks.filter((task) => task.status === status).map((task) => `
      <article class="task ${task.overdue ? "overdue" : ""}">
        <strong>${escapeHtml(task.title)}</strong>
        <p>${escapeHtml(task.description || "No details provided.")}</p>
        <div class="task-footer">
          <span>${escapeHtml(task.assigneeName)} · Due ${task.dueDate}${task.overdue ? " · Overdue" : ""}</span>
        </div>
        ${canUpdateTask(task, isAdmin) ? statusPicker(task) : ""}
      </article>
    `).join("");
    return `<section class="column"><h3>${status}</h3>${cards || "<p>No tasks</p>"}</section>`;
  }).join("");
}

function canUpdateTask(task, isAdmin) {
  return isAdmin || task.assigneeId === state.user.id;
}

function statusPicker(task) {
  return `
    <select class="status-select" data-task-id="${task.id}">
      ${["Todo", "In Progress", "Done"].map((status) => `<option ${task.status === status ? "selected" : ""}>${status}</option>`).join("")}
    </select>
  `;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;"
  }[char]));
}

async function loadDashboard() {
  const { dashboard } = await api("/api/dashboard");
  renderMetrics(dashboard);
}

async function loadProjects() {
  const { projects } = await api("/api/projects");
  state.projects = projects;
  if (!state.selectedProjectId && projects[0]) state.selectedProjectId = projects[0].id;
  renderProjects();
  if (state.selectedProjectId) await loadProject(state.selectedProjectId);
}

async function loadProject(projectId) {
  const { project } = await api(`/api/projects/${projectId}`);
  state.selectedProjectId = project.id;
  state.selectedProject = project;
  renderProjects();
  renderProject();
}

async function refreshApp() {
  renderShell();
  if (!state.token) return;
  await Promise.all([loadDashboard(), loadProjects()]);
}

els.loginTab.addEventListener("click", () => setAuthMode("login"));
els.signupTab.addEventListener("click", () => setAuthMode("signup"));

els.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    saveSession(await api("/api/auth/login", { method: "POST", body: JSON.stringify(formData(form)) }));
    form.reset();
    await refreshApp();
  } catch (error) {
    els.authMessage.textContent = error.message;
  }
});

els.signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    saveSession(await api("/api/auth/signup", { method: "POST", body: JSON.stringify(formData(form)) }));
    form.reset();
    await refreshApp();
  } catch (error) {
    els.authMessage.textContent = error.message;
  }
});

els.logoutButton.addEventListener("click", () => {
  clearSession();
  renderShell();
});

els.projectForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const payload = formData(form);
    const { project } = await api("/api/projects", { method: "POST", body: JSON.stringify(payload) });
    state.selectedProjectId = project.id;
    form.reset();
    await refreshApp();
    showToast("Project created");
  } catch (error) {
    showToast(error.message);
  }
});

els.projectList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-project-id]");
  if (!button) return;
  await loadProject(Number(button.dataset.projectId));
});

els.memberForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    await api(`/api/projects/${state.selectedProjectId}/members`, { method: "POST", body: JSON.stringify(formData(form)) });
    form.reset();
    await loadProject(state.selectedProjectId);
    showToast("Member updated");
  } catch (error) {
    showToast(error.message);
  }
});

els.taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const payload = formData(form);
    await api(`/api/projects/${state.selectedProjectId}/tasks`, { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    await refreshApp();
    showToast("Task created");
  } catch (error) {
    showToast(error.message);
  }
});

els.taskBoard.addEventListener("change", async (event) => {
  if (!event.target.matches("[data-task-id]")) return;
  try {
    await api(`/api/projects/${state.selectedProjectId}/tasks/${event.target.dataset.taskId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: event.target.value })
    });
    await refreshApp();
    showToast("Task updated");
  } catch (error) {
    showToast(error.message);
  }
});

refreshApp().catch(() => {
  clearSession();
  renderShell();
});
