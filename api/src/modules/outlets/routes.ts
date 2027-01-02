import { Router } from "express";
import { db } from "../../db";
import { requireAuth, requirePermission } from "../auth/middleware";
import { isHappyHour } from "../orders/price";
import { menuItemsNow } from "./menu";

export const outletRoutes = Router();

outletRoutes.get("/", requireAuth, requirePermission("outlet:read"), async (_req, res) => {
  // Only the signed-in company's outlets, for the admin outlet chooser
  const outlets = await db.outlet.findMany({
    where: { companyId: res.locals.staff.companyId },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  res.json(outlets);
});

outletRoutes.get("/:id", requireAuth, requirePermission("outlet:read"), async (req, res) => {
  // Always filter by the signed-in company: another company's ID finds nothing
  const outlet = await db.outlet.findFirst({
    where: { id: String(req.params.id), companyId: res.locals.staff.companyId },
    include: { stations: true },
  });
  if (!outlet) {
    res.status(404).json({ error: "not found" });
    return;
  }
  res.json(outlet);
});

// Menu on sale at this outlet now: current price, happy-hour mark and station.
// Another company's outlet returns not found.
outletRoutes.get("/:id/menu", requireAuth, requirePermission("outlet:read"), async (req, res) => {
  const outlet = await db.outlet.findFirst({
    where: { id: String(req.params.id), companyId: res.locals.staff.companyId },
    select: { id: true, name: true },
  });
  if (!outlet) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const items = await db.menuItem.findMany({
    where: { outletId: outlet.id, onSale: true },
    orderBy: [{ section: "asc" }, { name: "asc" }],
  });
  const now = new Date();
  res.json({ outlet, happyHour: isHappyHour(now), items: menuItemsNow(items, now) });
});
