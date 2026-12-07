import { createApp } from "./app.js";
import { createPrismaClient } from "./database.js";

const prisma = createPrismaClient(); // create the database client
const app = createApp(prisma); // build the express application
const port = Number(process.env.PORT ?? 3000); // choose the server port

const server = app.listen(port, () => {
  console.log(`Interactive Fiction is running at http://localhost:${port}`); // show the local address
});

for (const signal of ["SIGINT", "SIGTERM"]) { // handle normal shutdown signals
  process.on(signal, () => {
    server.close(async () => {
      await prisma.$disconnect(); // close the database connection
      process.exit(0); // exit after shutdown
    });
  });
}
