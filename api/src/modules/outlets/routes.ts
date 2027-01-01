import { Router } from "express";
import { db } from "../../db";
import { requireAuth, requirePermission } from "../auth/middleware";

export const outletRoutes = Router();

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
