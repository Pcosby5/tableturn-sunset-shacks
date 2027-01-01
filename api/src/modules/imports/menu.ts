import type { StationType } from "@prisma/client";
import { db } from "../../db";

const STATIONS: Record<string, StationType> = {
  bar: "BAR",
  kit: "KITCHEN",
  kitchen: "KITCHEN",
  piz: "PIZZA",
  pizza: "PIZZA",
  tan: "TANDOOR",
  tandoor: "TANDOOR",
  bea: "BEACH",
  "beach boy": "BEACH",
};

const TAX_BY_SECTION: Record<string, number> = { BAR: 18, FOOD: 5, BEACH: 18 };
const SMALL_WORDS = new Set(["and", "with", "or", "of", "the", "a"]);

export function titleCaseText(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word, index) => {
      const lower = word.toLowerCase();
      const core = lower.replace(/[^a-z]/g, "");
      if (index > 0 && SMALL_WORDS.has(core)) return lower;
      return lower.replace(/[a-z]/, (c) => c.toUpperCase());
    })
    .join(" ");
}

export function shackName(raw: string): string {
  const text = raw.trim();
  // "ANJUM" in the file means the Anjuna shack (client question 32)
  if (text.toUpperCase() === "ANJUM") return "Anjuna";
  return titleCaseText(text);
}

// Strip "Rs", "/-" and "+tax" from a price and return paise; null when blank
export function parsePaise(raw: unknown): number | null | "invalid" {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw * 100) : "invalid";
  const text = String(raw).trim();
  if (text === "") return null;
  const cleaned = text
    .replace(/rs\.?/gi, "")
    .replace(/\/-/g, "")
    .replace(/\+tax/gi, "")
    .replace(/[,\s]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return "invalid";
  return Math.round(Number(cleaned) * 100);
}

// 70% of normal, rounded to the nearest Rs 10, used where no happy-hour price is set
export function seventyPercent(pricePaise: number): number {
  return Math.round((pricePaise * 0.7) / 1000) * 1000;
}

export type RawRow = Record<string, unknown>;

export type MenuFileRow = {
  rowNumber: number;
  code: string;
  result: "LOADED" | "CORRECTED" | "LEFT_OUT";
  reason: string;
  outletName?: string;
  section?: string;
  name?: string;
  station?: StationType;
  pricePaise?: number;
  happyPricePaise?: number | null;
  taxPercent?: number;
  onSale?: boolean;
};

const field = (row: RawRow, name: string): unknown => {
  const key = Object.keys(row).find((k) => k.trim().toUpperCase() === name);
  return key === undefined ? undefined : row[key];
};

export function cleanMenuRow(row: RawRow, rowNumber: number): MenuFileRow {
  const code = String(field(row, "CODE") ?? "").trim().toUpperCase();
  const leaveOut = (reason: string): MenuFileRow => ({ rowNumber, code, result: "LEFT_OUT", reason });
  if (!code) return leaveOut("no item code");

  const rawShack = String(field(row, "SHACK") ?? "").trim();
  const rawSection = String(field(row, "SECTION") ?? "").trim();
  const rawItem = String(field(row, "ITEM") ?? "").trim();
  const rawStation = String(field(row, "MADE_AT") ?? "").trim();
  const rawPrice = field(row, "PRICE");
  const rawHappy = field(row, "HAPPY_HOUR_PRICE");
  const rawGst = String(field(row, "GST") ?? "").trim();

  if (!rawItem) return leaveOut("no item name");
  const outletName = shackName(rawShack);
  if (!outletName) return leaveOut("no shack");
  const section = rawSection.toUpperCase();
  const taxPercent = TAX_BY_SECTION[section];
  if (taxPercent === undefined) return leaveOut(`unknown section "${rawSection}"`);
  const station = STATIONS[rawStation.toLowerCase()];
  if (!station) return leaveOut(`unknown station "${rawStation}"`);

  const corrections: string[] = [];
  const name = titleCaseText(rawItem);
  if (rawItem !== name) corrections.push(`name "${rawItem}" -> "${name}"`);
  if (rawShack !== outletName) corrections.push(`shack "${rawShack}" -> ${outletName}`);
  if (rawSection !== section) corrections.push(`section "${rawSection}" -> ${section}`);
  if (rawStation !== station) corrections.push(`station "${rawStation}" -> ${station}`);

  const price = parsePaise(rawPrice);
  if (price === "invalid") return leaveOut(`price "${String(rawPrice)}" is not a number`);
  const onSale = price !== null;
  const pricePaise = price ?? 0;
  if (typeof rawPrice === "string" && rawPrice.trim() !== "" &&
      rawPrice.trim() !== (price === null ? "" : String(price / 100))) {
    corrections.push(`price "${rawPrice.trim()}" -> ₹${price! / 100}`);
  }
  if (!onSale) corrections.push("price missing: kept off sale");

  // Happy hour: bar items only. "HH" or a blank cell gets 70% of normal, rounded to Rs 10
  let happyPricePaise: number | null = null;
  const happyMark = typeof rawHappy === "string" && rawHappy.trim().toUpperCase() === "HH";
  if (!happyMark) {
    const parsedHappy = parsePaise(rawHappy);
    if (parsedHappy === "invalid") return leaveOut(`happy-hour price "${String(rawHappy)}" is not a number`);
    happyPricePaise = parsedHappy;
    if (typeof rawHappy === "string" && parsedHappy !== null &&
        rawHappy.trim() !== String(parsedHappy / 100)) {
      corrections.push(`happy-hour price "${rawHappy.trim()}" -> ₹${parsedHappy / 100}`);
    }
  }
  if (section === "BAR" && happyPricePaise === null && onSale) {
    happyPricePaise = seventyPercent(pricePaise);
    corrections.push(
      `happy-hour price set to 70% of normal, rounded to Rs 10 (₹${happyPricePaise / 100})`,
    );
  }
  if (section !== "BAR" && happyPricePaise !== null) {
    happyPricePaise = null;
    corrections.push("happy hour removed: bar items only");
  }

  const gstNumber = /(\d+)/.exec(rawGst);
  if (gstNumber && Number(gstNumber[1]) !== taxPercent) {
    corrections.push(`tax set to ${taxPercent}% by rule (file says "${rawGst}")`);
  }

  return {
    rowNumber,
    code,
    result: corrections.length ? "CORRECTED" : "LOADED",
    reason: corrections.length ? corrections.join("; ") : "as in file",
    outletName,
    section,
    name,
    station,
    pricePaise,
    happyPricePaise,
    taxPercent,
    onSale,
  };
}

// Loads the cleaned rows and writes the row report on the import job created by the API route
export async function importMenu(importId: string, companyId: string, rawRows: RawRow[]): Promise<void> {
  const results: MenuFileRow[] = [];
  const firstRowByCode = new Map<string, number>();
  const outlets = new Map<string, string>();

  for (let i = 0; i < rawRows.length; i++) {
    const rowNumber = i + 2; // row 1 is the header
    results.push(cleanMenuRow(rawRows[i], rowNumber));
    const current = results[results.length - 1];
    if (current.result === "LEFT_OUT") continue;

    const first = firstRowByCode.get(current.code);
    if (first !== undefined) {
      results[results.length - 1] = {
        ...current,
        result: "LEFT_OUT",
        reason: `duplicate of row ${first} (code ${current.code}), loaded once`,
      };
      continue;
    }
    firstRowByCode.set(current.code, rowNumber);

    try {
      // Match the outlet by name; create it if the file has a shack we do not have yet
      let outletId = outlets.get(current.outletName!);
      if (!outletId) {
        const outlet = await db.outlet.upsert({
          where: { companyId_name: { companyId, name: current.outletName! } },
          update: {},
          create: { companyId, name: current.outletName! },
        });
        outletId = outlet.id;
        outlets.set(current.outletName!, outletId);
      }
      const data = {
        name: current.name!,
        section: current.section!,
        station: current.station!,
        pricePaise: current.pricePaise!,
        happyPricePaise: current.happyPricePaise ?? null,
        taxPercent: current.taxPercent!,
        onSale: current.onSale!,
      };
      // Match by outlet and code, so loading the same file again updates and never duplicates
      await db.menuItem.upsert({
        where: { outletId_code: { outletId, code: current.code } },
        update: data,
        create: { outletId, code: current.code, ...data },
      });
    } catch (e) {
      results[results.length - 1] = {
        ...current,
        result: "LEFT_OUT",
        reason: `could not save: ${(e as Error).message.split("\n").pop()}`,
      };
      firstRowByCode.delete(current.code);
    }
  }

  const count = (r: string) => results.filter((x) => x.result === r).length;
  await db.importJob.update({
    where: { id: importId },
    data: {
      totalRows: results.length,
      loadedCount: count("LOADED"),
      correctedCount: count("CORRECTED"),
      leftOutCount: count("LEFT_OUT"),
      status: "COMPLETED",
      finishedAt: new Date(),
      error: null,
      rows: {
        deleteMany: {},
        create: results.map((r) => ({
          rowNumber: r.rowNumber,
          code: r.code,
          result: r.result,
          reason: r.reason,
        })),
      },
    },
  });
}
