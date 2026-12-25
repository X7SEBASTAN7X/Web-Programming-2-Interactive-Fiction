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

async function createStory(title) {
  const response = await fetch(`${baseUrl}/api/stories`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function createScene(storyId, title, body = "Scene text.") {
  const response = await fetch(`${baseUrl}/api/stories/${storyId}/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body }),
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function createChoice(sourceSceneId, text, targetSceneId) {
  return fetch(`${baseUrl}/api/scenes/${sourceSceneId}/choices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, targetSceneId }),
  });
}

async function assertJsonError(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("content-type"), /application\/json/);
  const body = await response.json();
  assert.equal(typeof body.error, "string");
  return body;
}

before(async () => {
  temporaryDirectory = await mkdtemp(join(tmpdir(), "interactive-fiction-choices-"));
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

after(async () => {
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

test("POST /api/scenes/:id/choices creates a choice and shows it on GET /api/scenes/:id", async () => {
  const story = await createStory("Cellar");
  const start = await createScene(story.id, "Dark Cellar");
  const next = await createScene(story.id, "Lit Hall");

  const response = await createChoice(start.id, "  Light a match  ", next.id);
  assert.equal(response.status, 201);
  const choice = await response.json();
  assert.equal(choice.text, "Light a match");
  assert.equal(choice.sourceSceneId, start.id);
  assert.equal(choice.targetSceneId, next.id);

  const readScene = await fetch(`${baseUrl}/api/scenes/${start.id}`);
  assert.equal(readScene.status, 200);
  const sceneWithChoices = await readScene.json();
  assert.deepEqual(sceneWithChoices.choicesFrom, [
    {
      ...choice,
      targetScene: { id: next.id, title: "Lit Hall" },
    },
  ]);
});

test("POST /api/scenes/:id/choices rejects a target scene from another story (Rule 1)", async () => {
  const storyA = await createStory("Story A");
  const storyB = await createStory("Story B");
  const sceneA = await createScene(storyA.id, "Scene A");
  const sceneB = await createScene(storyB.id, "Scene B");

  const response = await createChoice(sceneA.id, "Jump stories", sceneB.id);
  await assertJsonError(response, 400);
});

test("POST /api/scenes/:id/choices validates input and missing scenes", async () => {
  const story = await createStory("Validation");
  const scene = await createScene(story.id, "Only scene");

  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/bad/choices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Go", targetSceneId: scene.id }),
    }),
    400,
  );
  await assertJsonError(await createChoice(scene.id, "   ", scene.id), 400);
  await assertJsonError(await createChoice(scene.id, "Go", "not-a-number"), 400);
  await assertJsonError(
    await fetch(`${baseUrl}/api/scenes/${scene.id}/choices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Go", targetSceneId: scene.id, extra: true }),
    }),
    400,
  );
  await assertJsonError(await createChoice(999999, "Go", scene.id), 404);
  await assertJsonError(await createChoice(scene.id, "Go", 999999), 404);
});

test("PATCH /api/choices/:id updates fields and enforces Rule 1", async () => {
  const storyA = await createStory("Patch Story A");
  const storyB = await createStory("Patch Story B");
  const scene1 = await createScene(storyA.id, "Scene 1");
  const scene2 = await createScene(storyA.id, "Scene 2");
  const scene3 = await createScene(storyA.id, "Scene 3");
  const otherScene = await createScene(storyB.id, "Other Story Scene");

  const createResponse = await createChoice(scene1.id, "Go left", scene2.id);
  const choice = await createResponse.json();

  const renameResponse = await fetch(`${baseUrl}/api/choices/${choice.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "  Go right  " }),
  });
  assert.equal(renameResponse.status, 200);
  const renamed = await renameResponse.json();
  assert.equal(renamed.text, "Go right");
  assert.equal(renamed.targetSceneId, scene2.id);

  const retargetResponse = await fetch(`${baseUrl}/api/choices/${choice.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetSceneId: scene3.id }),
  });
  assert.equal(retargetResponse.status, 200);
  assert.equal((await retargetResponse.json()).targetSceneId, scene3.id);

  const crossStory = await fetch(`${baseUrl}/api/choices/${choice.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetSceneId: otherScene.id }),
  });
  await assertJsonError(crossStory, 400);

  await assertJsonError(
    await fetch(`${baseUrl}/api/choices/${choice.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }),
    400,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/choices/999999`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Nope" }),
    }),
    404,
  );
});

test("DELETE /api/choices/:id returns an empty 204 and deleting a scene cascades choices", async () => {
  const story = await createStory("Delete Story");
  const scene1 = await createScene(story.id, "Start");
  const scene2 = await createScene(story.id, "Middle");
  const scene3 = await createScene(story.id, "End");

  const c1 = await (await createChoice(scene1.id, "To middle", scene2.id)).json();
  const c2 = await (await createChoice(scene2.id, "To end", scene3.id)).json();

  const deleteChoice = await fetch(`${baseUrl}/api/choices/${c1.id}`, {
    method: "DELETE",
  });
  assert.equal(deleteChoice.status, 204);
  assert.equal(await deleteChoice.text(), "");
  await assertJsonError(
    await fetch(`${baseUrl}/api/choices/${c1.id}`, { method: "DELETE" }),
    404,
  );

  const c3 = await (await createChoice(scene1.id, "Enter middle", scene2.id)).json();
  const deleteScene = await fetch(`${baseUrl}/api/scenes/${scene2.id}`, {
    method: "DELETE",
  });
  assert.equal(deleteScene.status, 204);
  assert.equal(await deleteScene.text(), "");
  assert.equal(await prisma.choice.findUnique({ where: { id: c2.id } }), null);
  assert.equal(await prisma.choice.findUnique({ where: { id: c3.id } }), null);
});
