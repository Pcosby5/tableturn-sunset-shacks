import { Router } from "express";
import { Prisma } from "@prisma/client";
import { db } from "../../db";
import { requireAuth, requirePermission } from "../auth/middleware";

export const tabRoutes = Router();
const notFound = { error: "not found" };

// Open tab for one place, only in the signed-in person's outlet
tabRoutes.get("/tabs/open", requireAuth, requirePermission("order:create"), async (req, res) => {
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

const placeIds = (body: any) => {
  const { fromPlaceId, toPlaceId } = body ?? {};
  if (typeof fromPlaceId !== "string" || typeof toPlaceId !== "string") return null;
  if (!fromPlaceId || !toPlaceId || fromPlaceId === toPlaceId) return null;
  return { fromPlaceId, toPlaceId };
};

const busy = { error: "that place already has an open tab; join the tab instead" };
const raced = { error: "that place changed at the same time; try again" };
const isRace = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2002" || err.code === "P2034");

// Move an open tab to a free place. One transaction, one tab, same order lines.
tabRoutes.post("/tabs/move", requireAuth, requirePermission("tab:order"), async (req, res) => {
  const ids = placeIds(req.body);
  if (!ids) {
    res.status(400).json({ error: "fromPlaceId and toPlaceId must be two different places" });
    return;
  }
  const staff = res.locals.staff;
  const outletId: string = staff.outletId ?? "";
  try {
    const result = await db.$transaction(async (tx) => {
      const fromPlace = await tx.place.findFirst({ where: { id: ids.fromPlaceId, outletId } });
      const toPlace = await tx.place.findFirst({ where: { id: ids.toPlaceId, outletId } });
      if (!fromPlace || !toPlace) return { status: 404 as const, body: notFound };
      const tab = await tx.tab.findUnique({ where: { openPlaceId: fromPlace.id } });
      if (!tab) return { status: 404 as const, body: { error: "no open tab at this place" } };
      const taken = await tx.tab.findUnique({ where: { openPlaceId: toPlace.id } });
      if (taken) return { status: 409 as const, body: busy };
      // Only the place on the tab changes. Orders and lines keep their time, price and tax.
      await tx.tab.update({
        where: { id: tab.id },
        data: { placeId: toPlace.id, openPlaceId: toPlace.id },
      });
      await tx.tabLog.create({
        data: {
          tabId: tab.id, action: "MOVE", staffId: staff.id,
          fromPlaceId: fromPlace.id, toPlaceId: toPlace.id,
        },
      });
      return {
        status: 200 as const,
        body: {
          tabId: tab.id, action: "MOVE",
          from: { id: fromPlace.id, label: fromPlace.label },
          place: { id: toPlace.id, label: toPlace.label },
        },
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(result.status).json(result.body);
  } catch (err) {
    if (isRace(err)) {
      res.status(409).json(busy);
      return;
    }
    throw err;
  }
});

// Join the open tab at one place with the open tab at another place.
tabRoutes.post("/tabs/join", requireAuth, requirePermission("tab:order"), async (req, res) => {
  const ids = placeIds(req.body);
  if (!ids) {
    res.status(400).json({ error: "fromPlaceId and toPlaceId must be two different places" });
    return;
  }
  const staff = res.locals.staff;
  const outletId: string = staff.outletId ?? "";
  try {
    const result = await db.$transaction(async (tx) => {
      const fromPlace = await tx.place.findFirst({ where: { id: ids.fromPlaceId, outletId } });
      const toPlace = await tx.place.findFirst({ where: { id: ids.toPlaceId, outletId } });
      if (!fromPlace || !toPlace) return { status: 404 as const, body: notFound };
      const fromTab = await tx.tab.findUnique({ where: { openPlaceId: fromPlace.id } });
      if (!fromTab) return { status: 404 as const, body: { error: "no open tab at this place" } };
      const toTab = await tx.tab.findUnique({ where: { openPlaceId: toPlace.id } });
      if (!toTab) return { status: 409 as const, body: { error: "no open tab at the destination place; move the tab instead" } };
      // Move the orders to the destination tab. Orders and lines are kept as they are.
      await tx.order.updateMany({ where: { tabId: fromTab.id }, data: { tabId: toTab.id } });
      // Keep the old tab row for history; clear openPlaceId so the old place can open a new tab.
      await tx.tab.update({ where: { id: fromTab.id }, data: { openPlaceId: null } });
      await tx.tabLog.create({
        data: {
          tabId: toTab.id, action: "JOIN", staffId: staff.id,
          fromPlaceId: fromPlace.id, toPlaceId: toPlace.id,
        },
      });
      return {
        status: 200 as const,
        body: {
          tabId: toTab.id, action: "JOIN",
          from: { id: fromPlace.id, label: fromPlace.label },
          place: { id: toPlace.id, label: toPlace.label },
        },
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    res.status(result.status).json(result.body);
  } catch (err) {
    if (isRace(err)) {
      res.status(409).json(raced);
      return;
    }
    throw err;
  }
});
