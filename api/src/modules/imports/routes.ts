import express, { Router } from "express";
import * as XLSX from "xlsx";
import { db } from "../../db";
import { menuImportQueue } from "../../queue";
import { requireAuth, requirePermission } from "../auth/middleware";

export const importRoutes = Router();

// The menu file is sent as the raw request body (xlsx bytes)
const rawFile = express.raw({ type: () => true, limit: "5mb" });

importRoutes.post(
  "/menu",
  requireAuth,
  requirePermission("outlet:manage"),
  rawFile,
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "send the menu file as the request body" });
      return;
    }
    let rows: Record<string, unknown>[];
    try {
      const book = XLSX.read(req.body, { type: "buffer" });
      const sheet = book.Sheets["MENU"] ?? book.Sheets[book.SheetNames[0]];
      rows = sheet ? XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" }) : [];
    } catch {
      res.status(400).json({ error: "file is not a readable xlsx workbook" });
      return;
    }
    if (rows.length === 0) {
      res.status(400).json({ error: "no rows found in the MENU sheet" });
      return;
    }

    // Save the job first, then hand it to the queue; the worker does the loading
    const companyId = res.locals.staff.companyId as string;
    const job = await db.importJob.create({
      data: {
        companyId,
        status: "QUEUED",
        totalRows: rows.length,
        loadedCount: 0,
        correctedCount: 0,
        leftOutCount: 0,
      },
    });
    try {
      await menuImportQueue().add(
        "import",
        { importId: job.id, companyId, rows },
        { jobId: job.id, removeOnComplete: 100, removeOnFail: 100 },
      );
    } catch (e) {
      await db.importJob.update({
        where: { id: job.id },
        data: { status: "FAILED", error: `could not queue the import: ${(e as Error).message}`, finishedAt: new Date() },
      });
      res.status(503).json({ error: "import queue is not available, try again later" });
      return;
    }
    res.status(202).json({ id: job.id, status: job.status, totalRows: job.totalRows });
  },
);

importRoutes.get("/:id", requireAuth, requirePermission("outlet:manage"), async (req, res) => {
  const job = await db.importJob.findFirst({
    where: { id: String(req.params.id), companyId: res.locals.staff.companyId },
    include: { rows: { orderBy: { rowNumber: "asc" } } },
  });
  if (!job) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json({
    id: job.id,
    status: job.status,
    totalRows: job.totalRows,
    loaded: job.loadedCount,
    corrected: job.correctedCount,
    leftOut: job.leftOutCount,
    error: job.error,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    rows: job.rows.map((r) => ({
      rowNumber: r.rowNumber,
      code: r.code,
      result: r.result,
      reason: r.reason,
    })),
  });
});
