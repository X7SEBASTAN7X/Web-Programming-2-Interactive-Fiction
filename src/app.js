import express from "express";
import { fileURLToPath } from "node:url";

const publicDirectory = fileURLToPath(new URL("../public/", import.meta.url)); // locate browser files

export function createApp(prisma) { // create the api and page server
  const app = express();

  app.use(express.json()); // parse json request bodies
  app.use(express.static(publicDirectory)); // serve the browser page

  app.get("/api/stories", async (request, response, next) => { // list stories
    try {
      const stories = await prisma.story.findMany({ orderBy: { id: "asc" } });
      response.json(stories); // return the story list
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

    console.error(error); // keep server failures visible
    response.status(500).json({ error: "Internal server error." });
  });

  return app;
}
