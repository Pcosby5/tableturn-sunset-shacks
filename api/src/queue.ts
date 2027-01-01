import { Queue } from "bullmq";
import IORedis from "ioredis";
import type { RawRow } from "./modules/imports/menu";

export type MenuImportJob = {
  importId: string;
  companyId: string;
  rows: RawRow[];
};

export const MENU_IMPORT_QUEUE = "menu-import";

let envFileLoaded = false;
let connection: IORedis | undefined;
let queue: Queue<MenuImportJob> | undefined;

function redisUrl(): string {
  if (!envFileLoaded) {
    envFileLoaded = true;
    // Local dev keeps REDIS_URL in api/.env; on Render it is set in the service environment
    try {
      process.loadEnvFile();
    } catch {
      // No .env file: use the process environment
    }
  }
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("Set REDIS_URL before starting the API");
  return url;
}

// One shared Redis connection. BullMQ workers need maxRetriesPerRequest: null.
export function redisConnection(): IORedis {
  if (!connection) connection = new IORedis(redisUrl(), { maxRetriesPerRequest: null });
  return connection;
}

export function menuImportQueue(): Queue<MenuImportJob> {
  if (!queue) queue = new Queue<MenuImportJob>(MENU_IMPORT_QUEUE, { connection: redisConnection() });
  return queue;
}

export async function closeQueue(): Promise<void> {
  await queue?.close();
  queue = undefined;
  const conn = connection;
  connection = undefined;
  if (conn) await conn.quit();
}
