import { Router } from "express";
import type { StationType } from "@prisma/client";
import { db } from "../../db";
import { requireAuth, requirePermission } from "../auth/middleware";
import { priceAt } from "./price";

export const orderRoutes = Router();
const notFound = { error: "not found" };

// Places and drinks for the signed-in person's outlet
orderRoutes.get("/floor", requireAuth, requirePermission("tab:order"), async (_req, res) => {
  const outletId: string = res.locals.staff.outletId ?? "";
  const places = await db.place.findMany({ where: { outletId }, orderBy: { label: "asc" } });
  const items = await db.menuItem.findMany({ where: { outletId, onSale: true }, orderBy: { name: "asc" } });
  const now = new Date();
  res.json({ places, items: items.map((i) => ({ id: i.id, name: i.name, station: i.station, ...priceAt(i, now) })) });
});

orderRoutes.post("/orders", requireAuth, requirePermission("tab:order"), async (req, res) => {
  const { placeId, requestId, items } = req.body ?? {};
  const valid =
    typeof placeId === "string" && typeof requestId === "string" && Array.isArray(items) &&
    items.length > 0 &&
    items.every((i) => typeof i?.menuItemId === "string" && Number.isInteger(i.quantity) &&
      i.quantity > 0 && i.quantity <= 50);
  if (!valid) {
    res.status(400).json({ error: "placeId, requestId and items are required" });
    return;
  }
  const staff = res.locals.staff;
  const key = { staffId_requestId: { staffId: staff.id, requestId } };

  // Sending the same request twice must not add the drink twice
  const earlier = await db.order.findUnique({ where: key, include: { lines: { include: { menuItem: true } } } });
  if (earlier) {
    res.json(earlier);
    return;
  }
  const outletId: string = staff.outletId ?? "";
  const place = await db.place.findFirst({ where: { id: placeId, outletId } });
  const menu = await db.menuItem.findMany({
    where: { outletId, onSale: true, id: { in: items.map((i: { menuItemId: string }) => i.menuItemId) } },
  });
  const now = new Date();
  const lines = [];
  for (const i of items) {
    const item = menu.find((m) => m.id === i.menuItemId);
    if (!item) break;
    // Price and tax come from the server, never from the browser
    lines.push({ menuItemId: item.id, station: item.station, quantity: i.quantity, taxPercent: item.taxPercent, ...priceAt(item, now) });
  }
  if (!place || lines.length !== items.length) {
    res.status(404).json(notFound);
    return;
  }
  const tab = await db.tab.upsert({
    where: { openPlaceId: place.id },
    update: {},
    create: { placeId: place.id, openPlaceId: place.id },
  });
  const order = await db.order.create({
    data: { tabId: tab.id, staffId: staff.id, requestId, createdAt: now, lines: { create: lines } },
    include: { lines: { include: { menuItem: true } } },
  });
  res.status(201).json(order);
});

orderRoutes.get("/orders/:id", requireAuth, requirePermission("outlet:read"), async (req, res) => {
  const order = await db.order.findFirst({
    where: { id: String(req.params.id), staff: { companyId: res.locals.staff.companyId } },
    include: { lines: true },
  });
  if (!order) {
    res.status(404).json(notFound);
    return;
  }
  const total = order.lines.reduce(
    (sum, l) => sum + Math.round(l.quantity * l.unitPricePaise * (1 + l.taxPercent / 100)), 0);
  res.json({ ...order, status: "placed", totalPaise: total });
});

const STATION_TYPES: StationType[] = ["BAR", "KITCHEN", "TANDOOR", "PIZZA", "BEACH"];

orderRoutes.get("/kitchen/tickets", requireAuth, requirePermission("ticket:ready"), async (req, res) => {
  const staff = res.locals.staff;
  const outletId: string = staff.outletId ?? "";
  const asked = typeof req.query.station === "string" ? req.query.station.toUpperCase() : "";
  let station: StationType;

  if (staff.role === "STATION") {
    // Station staff see their own station only, whatever the query says
    const assigned = staff.stationId
      ? await db.station.findFirst({ where: { id: staff.stationId, outletId } })
      : null;
    if (!assigned) {
      res.status(403).json({ error: "no station assigned" });
      return;
    }
    if (asked && asked !== assigned.type) {
      res.status(403).json({ error: "this account can only see its own station" });
      return;
    }
    station = assigned.type;
  } else {
    if (!STATION_TYPES.includes(asked as StationType)) {
      res.status(400).json({ error: "station must be BAR, KITCHEN, TANDOOR, PIZZA or BEACH" });
      return;
    }
    station = asked as StationType;
  }

  const lines = await db.orderLine.findMany({
    where: { station, menuItem: { outletId } },
    include: { menuItem: true, order: { include: { tab: { include: { place: true } } } } },
    orderBy: { order: { createdAt: "asc" } },
  });
  res.json(lines.map((l) => ({
    id: l.id, item: l.menuItem.name, quantity: l.quantity, station: l.station,
    place: l.order.tab.place.label, at: l.order.createdAt,
  })));
});
