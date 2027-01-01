import express from "express";
import { authRoutes } from "./modules/auth/routes";
import { importRoutes } from "./modules/imports/routes";
import { orderRoutes } from "./modules/orders/routes";
import { outletRoutes } from "./modules/outlets/routes";
import { tabRoutes } from "./modules/tabs/routes";

export const app = express();
app.use(express.json());

app.get("/api/v1/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/outlets", outletRoutes);
app.use("/api/v1/imports", importRoutes);
app.use("/api/v1", orderRoutes);
app.use("/api/v1", tabRoutes);
