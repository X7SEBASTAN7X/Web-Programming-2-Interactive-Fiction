# Web Programming 2 - Interactive Fiction

## Setup

Follow these steps after cloning the repository.

### 1. Install the prerequisites

Install:

- [Node.js](https://nodejs.org/) 20.19 or newer
- npm (included with Node.js)
- Git

Check that Node.js and npm are available:

```bash
node --version
npm --version
```

### 2. Clone the project

```bash
git clone https://github.com/X7SEBASTAN7X/Web-Programming-2-Interactive-Fiction.git
cd Web-Programming-2-Interactive-Fiction
```

If you already have the project, only change into its directory:

```bash
cd Web-Programming-2-Interactive-Fiction
```

### 3. Install the dependencies

```bash
npm install
```

This installs Prisma, the SQLite adapter, Prisma Client, Commitlint, and Husky. The `prepare` script also activates the Git hooks in `.husky/`.

### 4. Configure the database

The project uses SQLite through Prisma. Create a local `.env` file in the project root if one does not already exist:

```env
DATABASE_URL="file:./dev.db"
```

Do not commit `.env`; it is already excluded by `.gitignore`.

### 5. Generate Prisma Client

```bash
npx prisma generate
```

The generated client is written to `src/generated/prisma/`. This directory is generated automatically and should not be edited or committed.

### 6. Create and apply the database migration

Run this the first time you set up the project, and whenever the Prisma schema changes during development:

```bash
npx prisma migrate dev --name init
```

This creates the local SQLite database (`dev.db`) and applies the migration. Use a descriptive name instead of `init` for later schema changes, for example:

```bash
npx prisma migrate dev --name add-game-state
```

### 7. Check the setup

Validate the Prisma schema:

```bash
npx prisma validate
```

Run the test command:

```bash
npm test
```

## Useful commands

Open Prisma Studio to inspect the local database:

```bash
npx prisma studio
```

Regenerate Prisma Client after changing `prisma/schema.prisma`:

```bash
npx prisma generate
```

Review the current Git changes:

```bash
git status
```

## Git hooks

Husky runs automatically after `npm install`:

- `.husky/pre-commit` runs `npm test`
- `.husky/commit-msg` checks commit messages with Commitlint

Use Conventional Commits, for example:

```text
feat: add player inventory
fix: correct scene transition
docs: update setup instructions
```

## Current project status

There is currently no `start` or `dev` script in `package.json`, so the project does not yet have a command to launch a web server. Use the Prisma commands above to set up and inspect the database while the application is being developed.
