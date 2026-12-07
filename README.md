# Web Programming 2 - Interactive Fiction

## Requirements

- Node.js 20.19 or newer
- npm (included with Node.js)
- Git

## Setup and run

From a clean clone, install dependencies:

```bash
npm install
```

Create a `.env` file in the project root:

```env
DATABASE_URL="file:./dev.db"
```

Generate Prisma Client and apply the committed database migrations:

```bash
npm run setup
```

Start the application:

```bash
npm start
```

Open <http://localhost:3000>. Set `PORT` to use a different port.

The setup script runs `prisma generate` followed by `prisma migrate deploy`.
The Prisma 7 schema keeps the SQLite provider in `prisma/schema.prisma`, while
`prisma7.config.ts` reads `DATABASE_URL` for CLI operations. The application
uses the `@prisma/adapter-better-sqlite3` driver adapter:

```js
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/index.js";

const adapter = new PrismaBetterSqlite3({ url: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
```

The Prisma Client generator is configured for JavaScript output so the
generated client runs directly in this Node ES-module application.
Generated client files are written to `src/generated/prisma/`; do not edit or
commit them. The `.env` file and local SQLite database files are also excluded
from Git.

## Tests and Prisma commands

Run the API tests:

```bash
npm test
```

Tests apply the committed migrations to a fresh SQLite database in the system
temporary directory and remove it afterward, so they do not touch `dev.db`.

Validate the schema or regenerate the client after editing it:

```bash
npx prisma validate
npx prisma generate
```

During development, create and apply a migration with a descriptive name:

```bash
npx prisma migrate dev --name describe-the-change
```

## Current functionality

- `GET /api/stories` returns all stories as JSON.
- `POST /api/stories` creates a story from a non-empty `title` and optional
  `summary`.
- The home page lists stories and provides a story creation form.

The initial schema includes `Story`, `Scene`, and `Choice`; scene and choice
authoring and playthrough features are not implemented yet.

The optional `Story.startScene` and the `Story.scenes` collection use distinct
named relations because both connect `Story` and `Scene`. The two `Choice`
relations to `Scene` are named `ChoiceSource` and `ChoiceTarget`. Deleting a
story cascades to its scenes; deleting a scene cascades to choices attached as
either source or target; deleting a start scene clears `startSceneId` with
`SetNull`.

## Git hooks

Husky runs `npm test` before commits and checks commit messages with Commitlint.
Use Conventional Commit messages, for example `feat: add story foundation`.
