import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApp } from "../src/app.js";
import { createPrismaClient } from "../src/database.js";
import { seedDefaultStory } from "../prisma/seed.js";

const projectRoot = resolve(import.meta.dirname, "..");
const prismaCli = join(projectRoot, "node_modules", "prisma", "build", "index.js");
let temporaryDirectory;
let prisma;
let server;
let baseUrl;

before(async () => {
  temporaryDirectory = await mkdtemp(join(tmpdir(), "interactive-fiction-seed-test-"));
  const databaseUrl = `file:${join(temporaryDirectory, "test.db").replaceAll("\\", "/")}`;

  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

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

test("seedDefaultStory creates one valid playable medieval story and is idempotent", async () => {
  const seeded = await seedDefaultStory(prisma);
  assert.ok(seeded);
  assert.equal(seeded.title, "The Lantern of the Old Mill");
  assert.equal(seeded.published, true);

  const duplicate = await seedDefaultStory(prisma);
  assert.equal(duplicate, null);

  const storyResponse = await fetch(`${baseUrl}/api/stories/${seeded.id}`);
  assert.equal(storyResponse.status, 200);
  const story = await storyResponse.json();
  assert.equal(story.scenes.length, 6);

  const publishResponse = await fetch(`${baseUrl}/api/stories/${seeded.id}/publish`, {
    method: "POST",
  });
  assert.equal(publishResponse.status, 200);

  const startPlayResponse = await fetch(`${baseUrl}/api/plays`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ storyId: seeded.id }),
  });
  assert.equal(startPlayResponse.status, 201);
  let play = await startPlayResponse.json();
  assert.equal(play.currentScene.title, "The Rusty Flagon");

  while (!play.currentScene.isEnding) {
    assert.ok(play.currentScene.choicesFrom.length > 0);
    const moveResponse = await fetch(`${baseUrl}/api/plays/${play.id}/choices`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choiceId: play.currentScene.choicesFrom[0].id }),
    });
    assert.equal(moveResponse.status, 200);
    play = await moveResponse.json();
  }

  assert.equal(play.currentScene.isEnding, true);
  assert.equal(play.currentScene.title, "A Hero's Reward");
});
