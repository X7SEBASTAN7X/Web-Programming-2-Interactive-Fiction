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

async function createStory(title) { // create a fixture story
  const response = await fetch(`${baseUrl}/api/stories`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function createScene(storyId, fields = {}) { // create a fixture scene
  const response = await fetch(`${baseUrl}/api/stories/${storyId}/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Opening",
      body: "A quiet beginning.",
      ...fields,
    }),
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function createChoice(sourceSceneId, text, targetSceneId) {
  const response = await fetch(`${baseUrl}/api/scenes/${sourceSceneId}/choices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, targetSceneId }),
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function assertJsonError(response, status) { // check consistent api errors
  assert.equal(response.status, status);
  assert.equal(response.headers.get("content-type").includes("application/json"), true);
  const body = await response.json();
  assert.equal(typeof body.error, "string");
  return body;
}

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

test("GET /api/stories returns an empty paginated result when there are no stories", async () => {
  const response = await fetch(`${baseUrl}/api/stories`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await response.json(), {
    items: [],
    page: 1,
    perPage: 10,
    total: 0,
    totalPages: 0,
  });
});

test("GET / serves the vanilla JavaScript story page", async () => { // check static page serving
  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /<main id="app"><\/main>/);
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
  assert.deepEqual(await listResponse.json(), {
    items: [story],
    page: 1,
    perPage: 10,
    total: 1,
    totalPages: 1,
  });
});

test("GET /api/stories searches, filters, paginates, and caps page size", async () => {
  const first = await createStory("Pagination filter first");
  const second = await createStory("Pagination filter second");
  const third = await createStory("Pagination filter third");
  await prisma.story.update({
    where: { id: third.id },
    data: { published: true, summary: "Blue moon archive" },
  });

  const firstPageResponse = await fetch(
    `${baseUrl}/api/stories?q=Pagination%20filter&page=1&perPage=1&published=false`,
  );
  const firstPage = await firstPageResponse.json();
  assert.deepEqual(firstPage.items.map(({ id }) => id), [first.id]);

  const pageResponse = await fetch(
    `${baseUrl}/api/stories?q=Pagination%20filter&page=2&perPage=1&published=false`,
  );
  assert.equal(pageResponse.status, 200);
  const page = await pageResponse.json();
  assert.deepEqual(page.items.map(({ id }) => id), [second.id]);
  assert.equal(page.page, 2);
  assert.equal(page.perPage, 1);
  assert.equal(page.total, 2);
  assert.equal(page.totalPages, 2);

  const publishedResponse = await fetch(
    `${baseUrl}/api/stories?q=blue%20moon&published=true`,
  );
  const publishedResult = await publishedResponse.json();
  assert.deepEqual(publishedResult.items.map(({ id }) => id), [third.id]);

  const clampedResponse = await fetch(
    `${baseUrl}/api/stories?q=Pagination%20filter&perPage=500`,
  );
  assert.equal((await clampedResponse.json()).perPage, 50);

  for (const query of [
    "?published=maybe",
    "?page=0",
    "?perPage=not-a-number",
    "?page=2&page=3",
  ]) {
    await assertJsonError(await fetch(`${baseUrl}/api/stories${query}`), 400);
  }

});

test("POST /api/stories/:id/publish publishes a valid graph with a cycle", async () => {
  const story = await createStory("Publish valid graph");
  const start = await createScene(story.id, { title: "Start" });
  const middle = await createScene(story.id, { title: "Middle" });
  const ending = await createScene(story.id, { title: "Ending", isEnding: true });
  await createChoice(start.id, "Continue", middle.id);
  await createChoice(middle.id, "Loop back", start.id);
  await createChoice(middle.id, "Finish", ending.id);
  await prisma.story.update({
    where: { id: story.id },
    data: { startSceneId: start.id },
  });

  const response = await fetch(`${baseUrl}/api/stories/${story.id}/publish`, {
    method: "POST",
  });
  assert.equal(response.status, 200);
  const published = await response.json();
  assert.equal(published.published, true);
  assert.equal(published.startSceneId, start.id);
});

test("POST /api/stories/:id/publish reports unreachable scenes and dead ends", async () => {
  const story = await createStory("Publish invalid graph");
  const start = await createScene(story.id, { title: "Start" });
  const deadEnd = await createScene(story.id, { title: "Dead end" });
  const ending = await createScene(story.id, { title: "Ending", isEnding: true });
  const unreachable = await createScene(story.id, { title: "Unreachable" });
  await createChoice(start.id, "Enter dead end", deadEnd.id);
  await createChoice(start.id, "Reach ending", ending.id);
  await createChoice(unreachable.id, "Join ending", ending.id);
  await prisma.story.update({
    where: { id: story.id },
    data: { startSceneId: start.id },
  });

  const response = await fetch(`${baseUrl}/api/stories/${story.id}/publish`, {
    method: "POST",
  });
  const body = await assertJsonError(response, 409);
  assert.equal(body.error, "this story cannot be published");
  assert.deepEqual(body.details, {
    startSceneMissing: false,
    unreachable: [{ id: unreachable.id, title: "Unreachable" }],
    deadEnds: [{ id: deadEnd.id, title: "Dead end" }],
  });
  assert.equal(
    (await prisma.story.findUnique({ where: { id: story.id } })).published,
    false,
  );
});

test("POST /api/stories/:id/publish explains a missing start scene", async () => {
  const story = await createStory("Publish without start");
  const scene = await createScene(story.id, { title: "Only scene" });

  const response = await fetch(`${baseUrl}/api/stories/${story.id}/publish`, {
    method: "POST",
  });
  const body = await assertJsonError(response, 409);
  assert.match(body.error, /start scene/);
  assert.equal(body.details.startSceneMissing, true);
  assert.deepEqual(body.details.unreachable, [{ id: scene.id, title: "Only scene" }]);
  assert.deepEqual(body.details.deadEnds, [{ id: scene.id, title: "Only scene" }]);
});

test("publishing rejects a start scene owned by another story", async () => {
  const story = await createStory("Foreign start story");
  const ownScene = await createScene(story.id, { title: "Owned scene", isEnding: true });
  const otherStory = await createStory("Other story");
  const foreignScene = await createScene(otherStory.id, {
    title: "Foreign start",
    isEnding: true,
  });
  await prisma.story.update({
    where: { id: story.id },
    data: { startSceneId: foreignScene.id },
  });

  const response = await fetch(`${baseUrl}/api/stories/${story.id}/publish`, {
    method: "POST",
  });
  const body = await assertJsonError(response, 409);
  assert.equal(body.details.startSceneMissing, true);
  assert.deepEqual(body.details.unreachable, [
    { id: ownScene.id, title: "Owned scene" },
  ]);
  assert.equal(
    (await prisma.story.findUnique({ where: { id: story.id } })).published,
    false,
  );
});

test("POST /api/stories/:id/publish rejects invalid and missing story ids", async () => {
  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/bad/publish`, { method: "POST" }),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/999999/publish`, { method: "POST" }),
    404,
  );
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

test("story routes read scenes and reject malformed or missing ids", async () => { // check story reads
  const story = await createStory("A story to read");
  const scene = await createScene(story.id);
  const target = await createScene(story.id, { title: "The Hall" });
  const choice = await createChoice(scene.id, "Open the door", target.id);
  const response = await fetch(`${baseUrl}/api/stories/${story.id}`);

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.title, story.title);
  assert.deepEqual(result.scenes.map(({ id }) => id), [scene.id, target.id]);
  assert.deepEqual(result.scenes[0].choicesFrom, [{
    id: choice.id,
    text: choice.text,
    targetScene: { id: target.id, title: "The Hall" },
  }]);
  assert.deepEqual(result.scenes[1].choicesFrom, []);

  await assertJsonError(await fetch(`${baseUrl}/api/stories/nope`), 400);
  await assertJsonError(await fetch(`${baseUrl}/api/stories/999999`), 404);
});

test("PATCH /api/stories updates fields and enforces start scene ownership", async () => { // check story updates
  const story = await createStory("Before edit");
  const scene = await createScene(story.id);
  const otherStory = await createStory("Another story");
  const otherScene = await createScene(otherStory.id);

  const response = await fetch(`${baseUrl}/api/stories/${story.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "After edit",
      summary: "A short summary.",
      startSceneId: scene.id,
    }),
  });
  assert.equal(response.status, 200);
  const updated = await response.json();
  assert.equal(updated.title, "After edit");
  assert.equal(updated.summary, "A short summary.");
  assert.equal(updated.startSceneId, scene.id);

  const wrongStart = await fetch(`${baseUrl}/api/stories/${story.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ startSceneId: otherScene.id }),
  });
  const wrongStartBody = await assertJsonError(wrongStart, 400);
  assert.match(wrongStartBody.error, /belong to this story/);

  const clearStart = await fetch(`${baseUrl}/api/stories/${story.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ startSceneId: null, summary: null }),
  });
  assert.equal(clearStart.status, 200);
  const cleared = await clearStart.json();
  assert.equal(cleared.startSceneId, null);
  assert.equal(cleared.summary, null);

  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/invalid`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Valid title" }),
    }),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/999999`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Valid title" }),
    }),
    404,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/${story.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "  " }),
    }),
    400,
  );
});

test("scene routes create, list, read, and update a scene", async () => { // check scene create and update
  const story = await createStory("Scene routes");
  const createResponse = await fetch(`${baseUrl}/api/stories/${story.id}/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "  First scene  ",
      body: "A path appears.",
      isEnding: true,
    }),
  });
  assert.equal(createResponse.status, 201);
  const scene = await createResponse.json();
  assert.equal(scene.title, "First scene");
  assert.equal(scene.isEnding, true);

  const listResponse = await fetch(`${baseUrl}/api/stories/${story.id}/scenes`);
  assert.equal(listResponse.status, 200);
  assert.deepEqual(await listResponse.json(), [scene]);

  const readResponse = await fetch(`${baseUrl}/api/scenes/${scene.id}`);
  assert.equal(readResponse.status, 200);
  assert.deepEqual(await readResponse.json(), { ...scene, choicesFrom: [] });

  const updateResponse = await fetch(`${baseUrl}/api/scenes/${scene.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "Revised scene",
      body: "The path leads onward.",
      isEnding: false,
    }),
  });
  assert.equal(updateResponse.status, 200);
  const updated = await updateResponse.json();
  assert.equal(updated.title, "Revised scene");
  assert.equal(updated.body, "The path leads onward.");
  assert.equal(updated.isEnding, false);

  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/bad/scenes`),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/999999/scenes`),
    404,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/not-an-id`),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/999999`),
    404,
  );
});

test("scene routes validate create and update input", async () => { // check scene validation
  const story = await createStory("Scene validation");
  const invalidCreate = await fetch(`${baseUrl}/api/stories/${story.id}/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: " ", body: "Text" }),
  });
  await assertJsonError(invalidCreate, 400);

  const scene = await createScene(story.id);
  const invalidUpdate = await fetch(`${baseUrl}/api/scenes/${scene.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isEnding: "yes" }),
  });
  await assertJsonError(invalidUpdate, 400);

  const missingStory = await fetch(`${baseUrl}/api/stories/999999/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Scene", body: "" }),
  });
  await assertJsonError(missingStory, 404);

  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/bad`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Valid title" }),
    }),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/999999`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Valid title" }),
    }),
    404,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/999999`, { method: "DELETE" }),
    404,
  );
});

test("deleting a scene returns an empty 204 and clears the start scene", async () => { // check scene deletion
  const story = await createStory("Scene deletion");
  const scene = await createScene(story.id);
  await prisma.story.update({
    where: { id: story.id },
    data: { startSceneId: scene.id },
  });

  const response = await fetch(`${baseUrl}/api/scenes/${scene.id}`, {
    method: "DELETE",
  });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
  assert.equal(
    (await prisma.story.findUnique({ where: { id: story.id } })).startSceneId,
    null,
  );

  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/${scene.id}`, { method: "DELETE" }),
    404,
  );
});

test("deleting a story returns an empty 204 and cascades to its scenes", async () => { // check story deletion
  const story = await createStory("Story deletion");
  const scene = await createScene(story.id);

  const response = await fetch(`${baseUrl}/api/stories/${story.id}`, {
    method: "DELETE",
  });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
  assert.equal(await prisma.scene.findUnique({ where: { id: scene.id } }), null);

  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/${story.id}`, { method: "DELETE" }),
    404,
  );
});

test("delete routes reject malformed ids", async () => { // check delete id validation
  await assertJsonError(
    await fetch(`${baseUrl}/api/stories/bad`, { method: "DELETE" }),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/bad`, { method: "DELETE" }),
    400,
  );
});
