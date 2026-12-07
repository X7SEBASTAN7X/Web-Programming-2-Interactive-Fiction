import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApp } from "../src/app.js";
import { createPrismaClient } from "../src/database.js";

const projectRoot = resolve(import.meta.dirname, "..");
const prismaCli = join(projectRoot, "node_modules", "prisma", "build", "index.js");
let temporaryDirectory;
let prisma;
let server;
let baseUrl;

before(async () => { // prepare an isolated database and server
  temporaryDirectory = await mkdtemp(join(tmpdir(), "interactive-fiction-test-"));
  const databaseUrl = `file:${join(temporaryDirectory, "test.db").replaceAll("\\", "/")}`;

  execFileSync(
    process.execPath,
    [prismaCli, "migrate", "deploy"],
    {
      cwd: projectRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "pipe",
    },
  );

  prisma = createPrismaClient(databaseUrl);
  const app = createApp(prisma);
  server = await new Promise((resolveServer) => {
    const httpServer = app.listen(0, () => resolveServer(httpServer));
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => { // close resources and remove test data
  if (server) {
    await new Promise((resolveClose, rejectClose) => {
      server.close((error) => {
        if (error) rejectClose(error);
        else resolveClose();
      });
    });
  }

  if (prisma) {
    await prisma.$disconnect();
  }

  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});

test("GET /api/stories returns an empty JSON array when there are no stories", async () => { // check the empty list
  const response = await fetch(`${baseUrl}/api/stories`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await response.json(), []);
});

test("GET / serves the vanilla JavaScript story page", async () => { // check static page serving
  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /<form id="story-form">/);
  assert.match(html, /<script type="module" src="\/app\.js">/);
});

test("POST /api/stories creates and returns a story", async () => { // check story creation
  const response = await fetch(`${baseUrl}/api/stories`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "The Clockwork Garden",
      summary: "A maze of turning hedges.",
    }),
  });
  const story = await response.json();

  assert.equal(response.status, 201);
  assert.equal(story.title, "The Clockwork Garden");
  assert.equal(story.summary, "A maze of turning hedges.");
  assert.equal(story.published, false);

  const listResponse = await fetch(`${baseUrl}/api/stories`);
  assert.deepEqual(await listResponse.json(), [story]);
});

test("POST /api/stories rejects invalid titles with a JSON error", async () => { // check title validation
  for (const body of [{}, { title: "   " }, { title: 42 }]) {
    const response = await fetch(`${baseUrl}/api/stories`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: "A non-empty title is required.",
    });
  }
});
