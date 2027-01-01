import { Router } from "express";
import { db } from "../../db";
import { requireAuth, requirePermission } from "../auth/middleware";

export const tabRoutes = Router();
const notFound = { error: "not found" };

// Open tab for one place, only in the signed-in person's outlet
tabRoutes.get("/tabs/open", requireAuth, requirePermission("tab:order"), async (req, res) => {
  const placeId = typeof req.query.placeId === "string" ? req.query.placeId : "";
  if (!placeId) {
    res.status(400).json({ error: "placeId is required" });
    return;
  }
  const outletId: string = res.locals.staff.outletId ?? "";
  const place = await db.place.findFirst({ where: { id: placeId, outletId } });
  if (!place) {
    res.status(404).json(notFound);
    return;
  }
  const tab = await db.tab.findUnique({
    where: { openPlaceId: place.id },
    include: {
      orders: {
        orderBy: { createdAt: "asc" },
        include: { lines: { include: { menuItem: true }, orderBy: { id: "asc" } } },
      },
    },
  });
  // Totals use the price and tax saved on each order line, never today's menu
  const lines = (tab?.orders ?? []).flatMap((order) =>
    order.lines.map((line) => {
      const subtotalPaise = line.quantity * line.unitPricePaise;
      const gstPaise = Math.round((subtotalPaise * line.taxPercent) / 100);
      return {
        id: line.id,
        orderId: order.id,
        name: line.menuItem.name,
        quantity: line.quantity,
        orderTime: order.createdAt,
        unitPricePaise: line.unitPricePaise,
        taxPercent: line.taxPercent,
        happyHour: line.happyHour,
        subtotalPaise,
        gstPaise,
        totalPaise: subtotalPaise + gstPaise,
      };
    }),
  );
  const subtotalPaise = lines.reduce((sum, l) => sum + l.subtotalPaise, 0);
  const gstPaise = lines.reduce((sum, l) => sum + l.gstPaise, 0);
  res.json({
    place: { id: place.id, label: place.label },
    tabId: tab?.id ?? null,
    openedAt: tab?.openedAt ?? null,
    lines,
    subtotalPaise,
    gstPaise,
    totalPaise: subtotalPaise + gstPaise,
  });
});
