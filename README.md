# Team Task Manager

A full-stack web app for creating projects, managing team members, assigning tasks, and tracking progress with role-based access control.

## Features

- Signup and login with JWT authentication
- Project creation and project-level team membership
- Admin and Member roles
- Admin-only member management and task creation
- Task assignment, due dates, and status tracking
- Members can update their assigned tasks
- Dashboard metrics for projects, tasks, completed work, and overdue work
- REST API with validation and relational PostgreSQL schema
- Local JSON fallback for quick development without a database

## Tech Stack

- Node.js
- Express
- PostgreSQL on Railway
- JWT authentication
- bcrypt password hashing
- Zod validation
- Vanilla HTML/CSS/JavaScript frontend

## Run Locally

```bash
npm install
copy .env.example .env
npm run dev
```

Open `http://localhost:3000`.

If `DATABASE_URL` is not set, the app stores local development data in `data/db.json`. For production, attach PostgreSQL and set `DATABASE_URL`.

## Seed Demo Data

```bash
npm run seed
```

Demo logins:

- Admin: `admin@demo.com` / `admin123`
- Member: `member@demo.com` / `member123`
- Designer: `designer@demo.com` / `designer123`

## Demo Flow

1. Sign up as the first user.
2. Create a project.
3. Sign up a second user in another browser or after logging out.
4. Log back in as the first user and add the second user's email to the project.
5. Create tasks and assign them to team members.
6. Log in as the assigned member and update task status.
7. Review dashboard totals and overdue counts.

## Railway Deployment

1. Push this project to GitHub.
2. Create a new Railway project from the GitHub repository.
3. Add a PostgreSQL database service in Railway.
4. In the web service variables, set:

```bash
JWT_SECRET=use-a-long-random-secret
DATABASE_URL=${{Postgres.DATABASE_URL}}
```

5. Railway should detect the Node app and run:

```bash
npm install
npm start
```

The server creates the required PostgreSQL tables on startup.

## REST API

### Auth

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/me`

### Projects

- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/:projectId`
- `POST /api/projects/:projectId/members` Admin only

### Tasks

- `POST /api/projects/:projectId/tasks` Admin only
- `PATCH /api/projects/:projectId/tasks/:taskId/status` Admin or assigned member

### Dashboard

- `GET /api/dashboard`

## Submission Checklist

- Live Railway URL
- GitHub repository URL
- README
- 2-5 minute demo video
