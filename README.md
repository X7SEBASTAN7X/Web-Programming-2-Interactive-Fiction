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

Create your local `.env` file from the example:

```bash
cp .env.example .env
```

Generate Prisma Client, apply the committed database migrations, and seed the sample story:

```bash
npm run setup
```

Start the application:

```bash
npm start
```

Open <http://localhost:3000>. Set `PORT` to use a different port.

The setup script runs `prisma generate`, `prisma migrate deploy`, and
`prisma db seed` (which adds one short playable medieval story if the database
is empty).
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

- `GET /api/stories` returns stories as paginated JSON. It supports `q`,
  `published`, `page`, and `perPage` query parameters; page size is capped at
  50.
- `POST /api/stories` creates a story from a non-empty `title` and optional
  `summary`.
- `GET /api/stories/:id` returns a story with its scenes, outgoing choices, and
  each choice's target scene.
- `PATCH` and `DELETE /api/stories/:id` update or remove a story.
- `POST /api/stories/:id/publish` publishes only stories with a start scene,
  all scenes reachable from it, and no non-ending scene without an outgoing
  choice. A `409` response includes the offending `unreachable` and `deadEnds`.
- `GET` and `POST /api/stories/:id/scenes` list or create its scenes.
- `GET`, `PATCH`, and `DELETE /api/scenes/:id` read, update, or remove a scene.
- `GET /api/scenes/:id` includes outgoing choices and their target scenes.
- `POST /api/scenes/:id/choices`, `PATCH /api/choices/:id`, and
  `DELETE /api/choices/:id` create, update, or remove choices.
- `POST /api/plays` starts a playthrough for a published story with a start
  scene. `GET /api/plays/:id` reads its current state, and
  `POST /api/plays/:id/choices` advances it.
- The home page lists, searches, filters, and creates stories. The story editor
  updates story details, sets its start scene, publishes the story, and creates
  or deletes scenes. Each scene has an editor for its title, text, ending flag,
  and outgoing choices. The player can start a published story, make choices,
  and replay after reaching an ending.

The API rejects malformed IDs and invalid fields with a readable JSON error.
Successful story and scene deletions return an empty `204` response. Deleting a
scene clears a story's start-scene reference and removes choices attached to
the scene. Deleting a scene that is the current scene of a playthrough is
rejected with `409`, and the playthrough is preserved.

The optional `Story.startScene` and the `Story.scenes` collection use distinct
named relations because both connect `Story` and `Scene`. The two `Choice`
relations to `Scene` are named `ChoiceSource` and `ChoiceTarget`. Deleting a
story cascades to its scenes; deleting a scene cascades to choices attached as
either source or target; deleting a start scene clears `startSceneId` with
`SetNull`.

## Contributors and design decisions

We believe the project reaches **Level 18**: full CRUD for stories, scenes, and
choices; server-enforced rules for cross-story choices (`400`), illegal moves
(`409`), and story graph validation (`409` with `unreachable` and `deadEnds`);
bounded story-list pagination; centralized Prisma error mapping; and automated
unit and HTTP tests (`npm test`). It also includes a medieval seed story.

- Vatsal Rana: Story and Scene foundation and CRUD, graph validation and publishing
  (Rule 3), and story-list filtering and pagination.
- Sebastian Seingier: Choice API and same-story validation (Rule 1), Playthrough model
  and API validation (Rule 2), and the Choice editor and Player interface.

The start scene is stored as a nullable `startSceneId` on `Story` instead of an
`isStart` flag on `Scene`, because a story is created before its scenes exist
and the schema then guarantees at most one start scene per story. Because both
`Story.scenes` and `Story.startScene` link `Story` and `Scene`, and `Choice` has
both `sourceScene` and `targetScene` links to `Scene`, those Prisma relations
are named explicitly.

Invalid request data uses `400`, missing records use `404`, and an illegal
playthrough move uses `409` because the payload is valid (`choiceId`) but
conflicts with the current scene stored in the database. An invalid graph also
uses `409` because publishing conflicts with the current story structure.

Deleting a story cascades to its scenes and playthroughs because those records
belong to that story. Deleting a scene cascades to choices attached as either
source or target, and deleting the start scene clears `startSceneId` with
`SetNull` so the story remains editable. The `Playthrough.currentScene`
relation uses `Restrict` so deleting a scene cannot silently drop an active
playthrough; deleting the whole story still cascades to its playthroughs.

Known issues / unimplemented features: video demonstration.

## Git hooks

Husky runs `npm test` before commits and checks commit messages with Commitlint.
Use Conventional Commit messages, for example `feat: add story foundation`.
