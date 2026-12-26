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

async function createScene(storyId, title, isEnding = false) {
  const response = await fetch(`${baseUrl}/api/stories/${storyId}/scenes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, body: `${title} body.`, isEnding }),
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

async function publishStoryForTest(storyId, startSceneId) {
  await prisma.story.update({
    where: { id: storyId },
    data: { startSceneId, published: true },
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
  temporaryDirectory = await mkdtemp(join(tmpdir(), "interactive-fiction-plays-"));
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

test("POST /api/plays rejects unpublished stories, missing start scenes, and invalid input", async () => {
  const draftStory = await createStory("Draft Story");
  await assertJsonError(
    await fetch(`${baseUrl}/api/plays`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storyId: draftStory.id }),
    }),
    409,
  );

  const noStartStory = await createStory("No Start");
  await prisma.story.update({
    where: { id: noStartStory.id },
    data: { published: true },
  });
  await assertJsonError(
    await fetch(`${baseUrl}/api/plays`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storyId: noStartStory.id }),
    }),
    409,
  );

  await assertJsonError(
    await fetch(`${baseUrl}/api/plays`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storyId: 999999 }),
    }),
    404,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/plays`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storyId: "bad" }),
    }),
    400,
  );
});

test("a player can start a playthrough and advance from start to ending", async () => {
  const story = await createStory("The Cellar");
  const start = await createScene(story.id, "Dark Cellar");
  const hall = await createScene(story.id, "Hall");
  const end = await createScene(story.id, "Exit", true);

  const c1 = await createChoice(start.id, "Light a match", hall.id);
  const c2 = await createChoice(hall.id, "Open the door", end.id);
  await publishStoryForTest(story.id, start.id);

  const startResponse = await fetch(`${baseUrl}/api/plays`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyId: story.id }),
  });
  assert.equal(startResponse.status, 201);
  const play = await startResponse.json();
  assert.equal(play.storyId, story.id);
  assert.equal(play.currentSceneId, start.id);
  assert.equal(play.currentScene.title, "Dark Cellar");
  assert.deepEqual(play.currentScene.choicesFrom, [{ id: c1.id, text: "Light a match" }]);
  assert.equal(play.currentScene.choicesFrom[0].targetSceneId, undefined);

  const readForged = await fetch(`${baseUrl}/api/plays/${play.id}?storyId=999&sceneId=${end.id}`);
  assert.equal(readForged.status, 200);
  assert.equal((await readForged.json()).currentSceneId, start.id);

  const move1 = await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ choiceId: c1.id }),
  });
  assert.equal(move1.status, 200);
  assert.equal((await move1.json()).currentSceneId, hall.id);

  const move2 = await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ choiceId: c2.id }),
  });
  assert.equal(move2.status, 200);
  const finalState = await move2.json();
  assert.equal(finalState.currentSceneId, end.id);
  assert.equal(finalState.currentScene.isEnding, true);
  assert.deepEqual(finalState.currentScene.choicesFrom, []);
});

test("deleting a scene used by a playthrough returns 409 and preserves the playthrough", async () => {
  const story = await createStory("Protected scene");
  const start = await createScene(story.id, "Start");
  await publishStoryForTest(story.id, start.id);

  const playResponse = await fetch(`${baseUrl}/api/plays`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyId: story.id }),
  });
  assert.equal(playResponse.status, 201);
  const play = await playResponse.json();

  const deleteResponse = await fetch(`${baseUrl}/api/scenes/${start.id}`, {
    method: "DELETE",
  });
  const body = await assertJsonError(deleteResponse, 409);
  assert.match(body.error, /still in use/);

  const readPlay = await fetch(`${baseUrl}/api/plays/${play.id}`);
  assert.equal(readPlay.status, 200);
  assert.equal((await readPlay.json()).currentSceneId, start.id);
  assert.ok(await prisma.scene.findUnique({ where: { id: start.id } }));
  assert.equal(
    (await prisma.story.findUnique({ where: { id: story.id } })).startSceneId,
    start.id,
  );
});

test("deleting a story still cascades to its playthroughs", async () => {
  const story = await createStory("Deleted story");
  const start = await createScene(story.id, "Start");
  await publishStoryForTest(story.id, start.id);

  const playResponse = await fetch(`${baseUrl}/api/plays`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyId: story.id }),
  });
  assert.equal(playResponse.status, 201);
  const play = await playResponse.json();

  const deleteResponse = await fetch(`${baseUrl}/api/stories/${story.id}`, {
    method: "DELETE",
  });
  assert.equal(deleteResponse.status, 204);
  assert.equal(await deleteResponse.text(), "");
  assert.equal(await prisma.playthrough.findUnique({ where: { id: play.id } }), null);
  assert.equal(await prisma.scene.findUnique({ where: { id: start.id } }), null);
});

test("POST /api/plays/:id/choices refuses illegal moves with 409 without moving (Rule 2)", async () => {
  const storyA = await createStory("Story A");
  const startA = await createScene(storyA.id, "Start A");
  const midA = await createScene(storyA.id, "Mid A");
  const endA = await createScene(storyA.id, "End A", true);
  await createChoice(startA.id, "Go to Mid", midA.id);
  const laterChoice = await createChoice(midA.id, "Skip to End", endA.id);
  await publishStoryForTest(storyA.id, startA.id);

  const storyB = await createStory("Story B");
  const startB = await createScene(storyB.id, "Start B");
  const endB = await createScene(storyB.id, "End B", true);
  const otherStoryChoice = await createChoice(startB.id, "Finish B", endB.id);
  await publishStoryForTest(storyB.id, startB.id);

  const playResponse = await fetch(`${baseUrl}/api/plays`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyId: storyA.id }),
  });
  const play = await playResponse.json();

  const wrongScene = await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ choiceId: laterChoice.id }),
  });
  await assertJsonError(wrongScene, 409);

  const afterWrongScene = await (await fetch(`${baseUrl}/api/plays/${play.id}`)).json();
  assert.equal(afterWrongScene.currentSceneId, startA.id);

  const wrongStory = await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ choiceId: otherStoryChoice.id }),
  });
  await assertJsonError(wrongStory, 409);

  const afterWrongStory = await (await fetch(`${baseUrl}/api/plays/${play.id}`)).json();
  assert.equal(afterWrongStory.currentSceneId, startA.id);

  await assertJsonError(
    await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choiceId: 999999 }),
    }),
    404,
  );
  await assertJsonError(
    await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choiceId: "bad" }),
    }),
    400,
  );
  await assertJsonError(await fetch(`${baseUrl}/api/plays/999999`), 404);
  await assertJsonError(await fetch(`${baseUrl}/api/plays/bad`), 400);
});
