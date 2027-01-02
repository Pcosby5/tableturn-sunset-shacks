import { Router } from "express";
import jwt from "jsonwebtoken";
import { db } from "../../db";
import { jwtSecret } from "./middleware";
import { verifyPin } from "./password";

export const authRoutes = Router();

authRoutes.post("/login", async (req, res) => {
  const { company, code, pin } = req.body ?? {};
  if (typeof company !== "string" || typeof code !== "string" || typeof pin !== "string") {
    res.status(400).json({ error: "company, code and pin are required" });
    return;
  }
  const staff = await db.staff.findFirst({
    where: { code, active: true, company: { code: company } },
    include: { station: true },
  });
  if (!staff || !verifyPin(pin, staff.pinHash)) {
    res.status(401).json({ error: "invalid login" });
    return;
  }
  const token = jwt.sign({ sub: staff.id }, jwtSecret(), { expiresIn: "12h" });
  // Only a station that belongs to the same outlet is shown
  const station = staff.station && staff.station.outletId === staff.outletId ? staff.station.type : null;
  res.json({ token, role: staff.role, station });
});
