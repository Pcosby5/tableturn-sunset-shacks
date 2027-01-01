import { app } from "./app";
import { redisConnection } from "./queue";
import { startMenuImportWorker } from "./workers/menuImport";

const port = Number(process.env.PORT) || 3000;

// Fail at start when REDIS_URL is missing, instead of on the first import
redisConnection();
startMenuImportWorker();

app.listen(port, "0.0.0.0", () => console.log(`API listening on ${port}`));
