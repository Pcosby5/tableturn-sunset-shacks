import { Worker } from "bullmq";
import { db } from "../db";
import { MENU_IMPORT_QUEUE, redisConnection, type MenuImportJob } from "../queue";
import { importMenu } from "../modules/imports/menu";

let worker: Worker<MenuImportJob> | undefined;

// Runs inside the API process; one worker per process
export function startMenuImportWorker(): Worker<MenuImportJob> {
  if (worker) return worker;
  worker = new Worker<MenuImportJob>(
    MENU_IMPORT_QUEUE,
    async (job) => {
      const { importId, companyId, rows } = job.data;
      await db.importJob.update({ where: { id: importId }, data: { status: "PROCESSING" } });
      try {
        await importMenu(importId, companyId, rows);
      } catch (e) {
        await db.importJob.update({
          where: { id: importId },
          data: { status: "FAILED", error: (e as Error).message, finishedAt: new Date() },
        });
        throw e;
      }
    },
    { connection: redisConnection() },
  );
  worker.on("failed", (job, err) => {
    console.error(`menu import job ${job?.id ?? "?"} failed: ${err.message}`);
  });
  return worker;
}

export async function stopMenuImportWorker(): Promise<void> {
  const current = worker;
  worker = undefined;
  if (current) await current.close();
}
