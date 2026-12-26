import express from "express";
import { nextTick } from "node:process";
import { fileURLToPath } from "node:url";
import { analyzeStoryGraph } from "./story-graph.js";

const publicDirectory = fileURLToPath(new URL("../public/", import.meta.url)); // locate browser files

function parseId(value) { // accept only positive integer ids
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function isRequestObject(value) { // reject missing and non-object bodies
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sendInvalidInput(response, error) { // return a readable validation error
  response.status(400).json({ error });
}

function requireBody(request, response, fields) {
  const body = request.body
  if (!isRequestObject(body)) {
    sendInvalidInput(response, 'Request body must be a JSON object.')
    return null
  }
  if (fields && !hasOnlyAllowedFields(body, fields)) {
    sendInvalidInput(response, "Invalid fields entered")
    return null
  }
  return body
}

function requireId(request, response, label) {
  const id = parseId(request.params.id)
  if (id === null) {
    sendInvalidInput(response, `${label} id must be a positive integer.`)
    return null
  }
  return id
}

async function formatPlayState(prisma, playId) {
  const play = await prisma.playthrough.findUnique({
    where: { id: playId }, include: {
      story: { select: { id: true, title: true } },
      currentScene: {
        select: {
          title: true, id: true, body: true, isEnding: true,
          choicesFrom: { orderBy: { id: "asc" }, select: { id: true, text: true } },

        }
      }
    }
  })
  if (!play) {
    return null
  }
  return play
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0
}

function isPositiveInt(value) {
  return Number.isSafeInteger(value) && value >= 1
}

function hasOnlyAllowedFields(body, allowedFields) {
  return Object.keys(body).every((field) => allowedFields.includes(field))
}

export function createApp(prisma) { // create the api and page server
  const app = express();

  app.use(express.json()); // parse json request bodies
  app.use(express.static(publicDirectory)); // serve the browser page

  app.get("/api/stories", async (request, response, next) => { // list stories
    const pageValue = request.query.page ?? "1";
    const perPageValue = request.query.perPage ?? "10";
    const page = typeof pageValue === "string" ? parseId(pageValue) : null;
    const requestedPerPage = typeof perPageValue === "string"
      ? parseId(perPageValue)
      : null;
    const publishedValue = request.query.published;
    const queryValue = request.query.q ?? "";

    if (page === null || requestedPerPage === null) {
      sendInvalidInput(response, "page and perPage must be positive integers.");
      return;
    }
    if (
      publishedValue !== undefined &&
      publishedValue !== "true" &&
      publishedValue !== "false"
    ) {
      sendInvalidInput(response, "published must be true or false.");
      return;
    }
    if (typeof queryValue !== "string") {
      sendInvalidInput(response, "q must be a single string.");
      return;
    }

    const perPage = Math.min(requestedPerPage, 50);
    const skip = (page - 1) * perPage;
    if (!Number.isSafeInteger(skip)) {
      sendInvalidInput(response, "page is too large.");
      return;
    }

    const where = {};
    if (publishedValue !== undefined) {
      where.published = publishedValue === "true";
    }
    const query = queryValue.trim();
    if (query) {
      where.OR = [
        { title: { contains: query } },
        { summary: { contains: query } },
      ];
    }

    try {
      const [total, items] = await Promise.all([
        prisma.story.count({ where }),
        prisma.story.findMany({
          where,
          orderBy: { id: "asc" },
          skip,
          take: perPage,
        }),
      ]);
      response.json({
        items,
        page,
        perPage,
        total,
        totalPages: Math.ceil(total / perPage),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/stories", async (request, response, next) => { // create a story
    const title = request.body?.title;
    if (typeof title !== "string" || title.trim().length === 0) { // require a title
      response.status(400).json({ error: "A non-empty title is required." });
      return;
    }

    const summary = request.body.summary;
    if (
      summary !== undefined &&
      summary !== null &&
      typeof summary !== "string"
    ) { // accept only text summaries
      response.status(400).json({ error: "Summary must be a string or null." });
      return;
    }

    try {
      const story = await prisma.story.create({
        data: {
          title: title.trim(), // save a clean title
          summary: typeof summary === "string" ? summary.trim() || null : null,
        },
      });
      response.status(201).json(story); // return the new story
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/stories/:id", async (request, response, next) => {
    const id = parseId(request.params.id);
    if (id === null) {
      sendInvalidInput(response, "Story id must be a positive integer.");
      return;
    }

    try {
      const story = await prisma.story.findUnique({
        where: { id },
        include: {
          scenes: {
            orderBy: { id: "asc" },
            include: {
              choicesFrom: {
                orderBy: { id: "asc" },
                select: {
                  id: true,
                  text: true,
                  targetScene: { select: { id: true, title: true } },
                },
              },
            },
          },
        },
      });
      if (!story) {
        response.status(404).json({ error: "Story not found." });
        return;
      }

      response.json(story);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/stories/:id", async (request, response, next) => {
    const id = parseId(request.params.id);
    if (id === null) {
      sendInvalidInput(response, "Story id must be a positive integer.");
      return;
    }

    const body = request.body;
    if (!isRequestObject(body)) {
      sendInvalidInput(response, "Request body must be a JSON object.");
      return;
    }

    const allowedFields = new Set(["title", "summary", "startSceneId"]);
    if (Object.keys(body).some((field) => !allowedFields.has(field))) {
      sendInvalidInput(response, "Request contains an unsupported field.");
      return;
    }

    const data = {};
    if (Object.hasOwn(body, "title")) {
      if (typeof body.title !== "string" || body.title.trim().length === 0) {
        sendInvalidInput(response, "A non-empty title is required.");
        return;
      }
      data.title = body.title.trim();
    }
    if (Object.hasOwn(body, "summary")) {
      if (body.summary !== null && typeof body.summary !== "string") {
        sendInvalidInput(response, "Summary must be a string or null.");
        return;
      }
      data.summary = typeof body.summary === "string"
        ? body.summary.trim() || null
        : null;
    }
    if (Object.hasOwn(body, "startSceneId")) {
      if (body.startSceneId === null) {
        data.startSceneId = null;
      } else if (
        !Number.isSafeInteger(body.startSceneId) ||
        body.startSceneId < 1
      ) {
        sendInvalidInput(response, "Start scene id must be a positive integer or null.");
        return;
      } else {
        data.startSceneId = body.startSceneId;
      }
    }
    if (Object.keys(data).length === 0) {
      sendInvalidInput(response, "Provide at least one story field to update.");
      return;
    }

    try {
      const story = await prisma.story.findUnique({ where: { id } });
      if (!story) {
        response.status(404).json({ error: "Story not found." });
        return;
      }

      if (data.startSceneId !== undefined && data.startSceneId !== null) {
        const scene = await prisma.scene.findUnique({
          where: { id: data.startSceneId },
          select: { storyId: true },
        });
        if (!scene || scene.storyId !== id) {
          sendInvalidInput(response, "Start scene must belong to this story.");
          return;
        }
      }

      const updatedStory = await prisma.story.update({ where: { id }, data });
      response.json(updatedStory);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/stories/:id/publish", async (request, response, next) => {
    const id = requireId(request, response, "Story");
    if (id === null) return;

    try {
      const story = await prisma.story.findUnique({
        where: { id },
        select: {
          id: true,
          startSceneId: true,
          scenes: {
            orderBy: { id: "asc" },
            select: {
              id: true,
              title: true,
              isEnding: true,
              choicesFrom: { select: { targetSceneId: true } },
            },
          },
        },
      });
      if (!story) {
        response.status(404).json({ error: "Story not found." });
        return;
      }

      const graph = analyzeStoryGraph(story);
      if (
        !graph.startSceneExists ||
        graph.unreachable.length > 0 ||
        graph.deadEnds.length > 0
      ) {
        const error = graph.startSceneExists
          ? "this story cannot be published"
          : "this story cannot be published: a start scene must be set in this story";
        response.status(409).json({
          error,
          details: {
            startSceneMissing: !graph.startSceneExists,
            unreachable: graph.unreachable,
            deadEnds: graph.deadEnds,
          },
        });
        return;
      }

      const publishedStory = await prisma.story.update({
        where: { id },
        data: { published: true },
      });
      response.json(publishedStory);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/stories/:id", async (request, response, next) => {
    const id = parseId(request.params.id);
    if (id === null) {
      sendInvalidInput(response, "Story id must be a positive integer.");
      return;
    }

    try {
      await prisma.story.delete({ where: { id } });
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/stories/:id/scenes", async (request, response, next) => {
    const storyId = parseId(request.params.id);
    if (storyId === null) {
      sendInvalidInput(response, "Story id must be a positive integer.");
      return;
    }

    try {
      const story = await prisma.story.findUnique({
        where: { id: storyId },
        select: { id: true },
      });
      if (!story) {
        response.status(404).json({ error: "Story not found." });
        return;
      }

      const scenes = await prisma.scene.findMany({
        where: { storyId },
        orderBy: { id: "asc" },
      });
      response.json(scenes);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/stories/:id/scenes", async (request, response, next) => {
    const storyId = parseId(request.params.id);
    if (storyId === null) {
      sendInvalidInput(response, "Story id must be a positive integer.");
      return;
    }

    const body = request.body;
    if (!isRequestObject(body)) {
      sendInvalidInput(response, "Request body must be a JSON object.");
      return;
    }
    if (typeof body.title !== "string" || body.title.trim().length === 0) {
      sendInvalidInput(response, "A non-empty title is required.");
      return;
    }
    if (typeof body.body !== "string") {
      sendInvalidInput(response, "Scene body must be a string.");
      return;
    }
    if (body.isEnding !== undefined && typeof body.isEnding !== "boolean") {
      sendInvalidInput(response, "isEnding must be a boolean.");
      return;
    }
    if (Object.keys(body).some((field) => !["title", "body", "isEnding"].includes(field))) {
      sendInvalidInput(response, "Request contains an unsupported field.");
      return;
    }

    try {
      const story = await prisma.story.findUnique({
        where: { id: storyId },
        select: { id: true },
      });
      if (!story) {
        response.status(404).json({ error: "Story not found." });
        return;
      }

      const scene = await prisma.scene.create({
        data: {
          storyId,
          title: body.title.trim(),
          body: body.body,
          isEnding: body.isEnding ?? false,
        },
      });
      response.status(201).json(scene);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/scenes/:id", async (request, response, next) => {
    const id = parseId(request.params.id);
    if (id === null) {
      sendInvalidInput(response, "Scene id must be a positive integer.");
      return;
    }

    try {
      const scene = await prisma.scene.findUnique({
        where: { id },
        include: {
          choicesFrom: {
            orderBy: { id: "asc" },
            include: { targetScene: { select: { id: true, title: true } } }
          }
        }
      });
      if (!scene) {
        response.status(404).json({ error: "Scene not found." });
        return;
      }

      response.json(scene);
    } catch (error) {
      next(error);
    }
  });

  app.patch("/api/scenes/:id", async (request, response, next) => {
    const id = parseId(request.params.id);
    if (id === null) {
      sendInvalidInput(response, "Scene id must be a positive integer.");
      return;
    }

    const body = request.body;
    if (!isRequestObject(body)) {
      sendInvalidInput(response, "Request body must be a JSON object.");
      return;
    }

    const allowedFields = new Set(["title", "body", "isEnding"]);
    if (Object.keys(body).some((field) => !allowedFields.has(field))) {
      sendInvalidInput(response, "Request contains an unsupported field.");
      return;
    }

    const data = {};
    if (Object.hasOwn(body, "title")) {
      if (typeof body.title !== "string" || body.title.trim().length === 0) {
        sendInvalidInput(response, "A non-empty title is required.");
        return;
      }
      data.title = body.title.trim();
    }
    if (Object.hasOwn(body, "body")) {
      if (typeof body.body !== "string") {
        sendInvalidInput(response, "Scene body must be a string.");
        return;
      }
      data.body = body.body;
    }
    if (Object.hasOwn(body, "isEnding")) {
      if (typeof body.isEnding !== "boolean") {
        sendInvalidInput(response, "isEnding must be a boolean.");
        return;
      }
      data.isEnding = body.isEnding;
    }
    if (Object.keys(data).length === 0) {
      sendInvalidInput(response, "Provide at least one scene field to update.");
      return;
    }

    try {
      const scene = await prisma.scene.update({ where: { id }, data });
      response.json(scene);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/scenes/:id", async (request, response, next) => {
    const id = parseId(request.params.id);
    if (id === null) {
      sendInvalidInput(response, "Scene id must be a positive integer.");
      return;
    }

    try {
      await prisma.scene.delete({ where: { id } });
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/scenes/:id/choices", async (request, response, next) => {
    const sceneId = requireId(request, response, "Scene");
    if (sceneId === null) return;

    const body = requireBody(request, response, ['text', 'targetSceneId'])
    if (body === null) return;

    if (!isNonEmptyString(body.text)) {
      sendInvalidInput(response, "Choice text cannot be empty")
      return
    }
    if (!isPositiveInt(body.targetSceneId)) {
      sendInvalidInput(response, "Invalid TargetSceneId, must be a positive integer")
      return
    }
    try {
      const sourceScene = await prisma.scene.findUnique({
        where: { id: sceneId },
        select: { id: true, storyId: true }
      })
      const targetScene = await prisma.scene.findUnique({
        where: { id: body.targetSceneId },
        select: { id: true, storyId: true }
      })
      if (!sourceScene || !targetScene) {
        response.status(404).json({ error: "Source or Target Scene not found" })
        return
      }
      if (sourceScene.storyId !== targetScene.storyId) {
        sendInvalidInput(response, "Choice target must be from the same story")
        return
      }
      const choice = await prisma.choice.create({
        data: {
          text: body.text.trim(),
          sourceSceneId: sceneId,
          targetSceneId: body.targetSceneId
        }
      })
      response.status(201).json(choice);
    } catch (error) {
      next(error)
    }

  });

  app.delete("/api/choices/:id", async (request, response, next) => {
    const choiceId = requireId(request, response, "Choice")
    if (choiceId === null) return;

    try {
      await prisma.choice.delete({ where: { id: choiceId } })
      response.status(204).end()
    } catch (error) {
      next(error)
    }

  });
  app.patch("/api/choices/:id", async (request, response, next) => {
    const choiceId = requireId(request, response, "Choice")
    if (choiceId === null) return;

    const body = requireBody(request, response, ['text', 'targetSceneId'])
    if (body === null) return;

    const data = {}
    if (Object.hasOwn(body, "text")) {
      if (!isNonEmptyString(body.text)) {
        sendInvalidInput(response, "Text cannot be empty")
        return
      }
      data.text = body.text.trim()
    }
    if (Object.hasOwn(body, "targetSceneId")) {
      if (!isPositiveInt(body.targetSceneId)) {
        sendInvalidInput(response, "Invalid Scene Id, must be a positive integer")
        return
      }
      data.targetSceneId = body.targetSceneId
    }
    if (Object.keys(data).length === 0) {
      sendInvalidInput(response, "Nothing to change")
      return
    }
    try {
      const existingChoice = await prisma.choice.findUnique({
        where: { id: choiceId },
        include: { sourceScene: { select: { storyId: true } } }
      })
      if (!existingChoice) {
        response.status(404).json({ error: "Choice not found" });
        return
      }
      if (data.targetSceneId !== undefined) {
        const targetScene = await prisma.scene.findUnique({
          where: { id: data.targetSceneId },
          select: { id: true, storyId: true }
        })
        if (!targetScene) {
          response.status(404).json({ error: "Target Scene not found" });
          return
        }
        if (targetScene.storyId !== existingChoice.sourceScene.storyId) {
          sendInvalidInput(response, "Source and target have different StoryId")
          return
        }
      }

      const updated = await prisma.choice.update({
        where: { id: choiceId }, data
      })
      response.json(updated)
    } catch (error) {
      next(error)
    }
  })



  app.post("/api/plays", async (request, response, next) => {
    const body = requireBody(request, response, ['storyId'])
    if (body === null) return;
    if (!isPositiveInt(body.storyId)) {
      sendInvalidInput(response, "Invalid storyId, must be a positive integer")
      return
    }
    try {
      const story = await prisma.story.findUnique({
        where: { id: body.storyId },
        select: { id: true, published: true, startSceneId: true }
      })
      if (!story) {
        response.status(404).json({ error: "Story Not found." });
        return
      }
      if (!story.published) {
        response.status(409).json({ error: "Story must be published before playing" })
        return
      }
      if (story.startSceneId === null) {
        response.status(409).json({ error: "Story does not have a start Scene" })
        return
      }
      const play = await prisma.playthrough.create({
        data: { storyId: story.id, currentSceneId: story.startSceneId }
      })
      const state = await formatPlayState(prisma, play.id)
      response.status(201).json(state)
    } catch (error) {
      next(error)
    }
  })
  app.get("/api/plays/:id", async (request, response, next) => {
    const playId = requireId(request, response, "Playthrough")
    if (playId === null) return;

    try {
      const state = await formatPlayState(prisma, playId)
      if (!state) {
        response.status(404).json({ error: "Play Not found." });
        return
      }
      response.json(state)
    } catch (error) {
      next(error)
    }

  })
  app.post("/api/plays/:id/choices", async (request, response, next) => {
    const playId = requireId(request, response, "Playthrough")
    if (playId === null) return;

    const body = requireBody(request, response, ['choiceId'])
    if (body === null) return;

    if (!isPositiveInt(body.choiceId)) {
      sendInvalidInput(response, "Choice id must be a positive integer.")
      return
    }
    try {
      const play = await prisma.playthrough.findUnique({
        where: { id: playId }
      })
      if (!play) {
        response.status(404).json({ error: "Play Not found." });
        return
      }
      const choice = await prisma.choice.findUnique({
        where: { id: body.choiceId },
        include: { sourceScene: { select: { storyId: true } } }
      })
      if (!choice) {
        response.status(404).json({ error: "Choice Not found." });
        return
      }
      if (choice.sourceScene.storyId !== play.storyId) {
        response.status(409).json({ error: "Scenes dont belong in the same story." });
        return
      }
      if (choice.sourceSceneId !== play.currentSceneId) {
        response.status(409).json({ error: "Current and Source scene mismatch." });
        return
      }
      await prisma.playthrough.update({
        where: { id: playId },
        data: { currentSceneId: choice.targetSceneId }
      })
      const state = await formatPlayState(prisma, playId)
      response.json(state)
    } catch (error) {
      next(error)
    }

  })








  app.use((request, response) => { // return json for unknown routes
    response.status(404).json({ error: "Not found." });
  });

  app.use((error, request, response, next) => { // report request errors as json
    if (response.headersSent) {
      next(error);
      return;
    }

    if (error.status === 400 && error.type === "entity.parse.failed") { // explain invalid json
      response.status(400).json({ error: "Request body must be valid JSON." });
      return;
    }

    if (error.code === "P2025") {
      response.status(404).json({ error: "Record not found." });
      return;
    }
    if (error.code === "P2002") {
      response.status(409).json({ error: "Unique Constraint Failed" });
      return;
    }
    if (error.code === "P2003") {
      response.status(409).json({
        error: "The record is still in use and cannot be deleted.",
      });
      return;
    }

    console.error(error); // keep server failures visible
    response.status(500).json({ error: "Internal server error." });
  });

  return app;
}
