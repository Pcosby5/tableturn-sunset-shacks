import { Router } from "express";
import type { OrderSource, OrderStatus, StationType } from "@prisma/client";
import { db } from "../../db";
import { requireAuth, requirePermission } from "../auth/middleware";
import { priceAt } from "./price";

export const orderRoutes = Router();
const notFound = { error: "not found" };

const ORDER_SOURCES: OrderSource[] = ["COUNTER", "CAPTAIN", "TABLE_QR", "ORDER_DESK"];
// Which source each role may place. TABLE_QR is kept for the guest QR ordering
// the client deferred: it exists as a source but no role can place it from the API.
const SOURCES_BY_ROLE: Record<string, OrderSource[]> = {
  CAPTAIN: ["CAPTAIN"],
  CASHIER: ["COUNTER", "ORDER_DESK"],
};

const ORDER_STATUSES: OrderStatus[] = ["PLACED", "PREPARING", "READY", "SERVED"];
const NEXT_STATUS: Record<OrderStatus, OrderStatus | null> = {
  PLACED: "PREPARING",
  PREPARING: "READY",
  READY: "SERVED",
  SERVED: null,
};

// Places and drinks for the signed-in person's outlet
orderRoutes.get("/floor", requireAuth, requirePermission("order:create"), async (_req, res) => {
  const outletId: string = res.locals.staff.outletId ?? "";
  const places = await db.place.findMany({ where: { outletId }, orderBy: { label: "asc" } });
  const items = await db.menuItem.findMany({ where: { outletId, onSale: true }, orderBy: { name: "asc" } });
  const now = new Date();
  res.json({ places, items: items.map((i) => ({ id: i.id, name: i.name, station: i.station, ...priceAt(i, now) })) });
});

orderRoutes.post("/orders", requireAuth, requirePermission("order:create"), async (req, res) => {
  const { placeId, requestId, items, source: askedSource } = req.body ?? {};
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
  const role = staff.role as string;
  if (askedSource !== undefined && !ORDER_SOURCES.includes(askedSource as OrderSource)) {
    res.status(400).json({ error: "source must be COUNTER, CAPTAIN, TABLE_QR or ORDER_DESK" });
    return;
  }
  // The server sets the source from the role; a client cannot pick another one
  const source = (askedSource ?? (role === "CAPTAIN" ? "CAPTAIN" : undefined)) as OrderSource | undefined;
  if (!source) {
    res.status(400).json({ error: "source is required: COUNTER or ORDER_DESK" });
    return;
  }
  if (!(SOURCES_BY_ROLE[role] ?? []).includes(source)) {
    res.status(403).json({ error: `this role cannot place ${source} orders` });
    return;
  }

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
    data: { tabId: tab.id, staffId: staff.id, requestId, source, createdAt: now, lines: { create: lines } },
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
  res.json({ ...order, totalPaise: total });
});

// Move an order on: PLACED -> PREPARING -> READY -> SERVED only.
// Any other change is refused and the order stays as it was.
orderRoutes.post("/orders/:id/status", requireAuth, requirePermission("order:status"), async (req, res) => {
  const asked = req.body?.status as OrderStatus;
  if (!ORDER_STATUSES.includes(asked)) {
    res.status(400).json({ error: "status must be PLACED, PREPARING, READY or SERVED" });
    return;
  }
  const staff = res.locals.staff;
  const order = await db.order.findFirst({
    where: { id: String(req.params.id), tab: { place: { outlet: { companyId: staff.companyId } } } },
    include: { lines: true, tab: { include: { place: true } } },
  });
  if (!order) {
    res.status(404).json(notFound);
    return;
  }

  if (staff.role === "STATION") {
    // Station staff change only orders that include a line for their own station
    const station = staff.stationId
      ? await db.station.findFirst({ where: { id: staff.stationId, outletId: staff.outletId ?? "" } })
      : null;
    if (!station) {
      res.status(403).json({ error: "no station assigned" });
      return;
    }
    if (order.tab.place.outletId !== staff.outletId || !order.lines.some((l) => l.station === station.type)) {
      res.status(403).json({ error: "this order is not for your station" });
      return;
    }
  }

  const next = NEXT_STATUS[order.status];
  if (next === null || asked !== next) {
    res.status(409).json({
      error: `order can only move PLACED → PREPARING → READY → SERVED (now ${order.status})`,
    });
    return;
  }
  // Update only if nobody else changed it in the meantime
  const changed = await db.order.updateMany({
    where: { id: order.id, status: order.status },
    data: { status: next },
  });
  if (changed.count === 0) {
    res.status(409).json({ error: "order status changed by someone else; load it again" });
    return;
  }
  const updated = await db.order.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } });
  const total = updated.lines.reduce(
    (sum, l) => sum + Math.round(l.quantity * l.unitPricePaise * (1 + l.taxPercent / 100)), 0);
  res.json({ ...updated, totalPaise: total });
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
