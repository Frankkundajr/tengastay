"use strict";
// TengaStay engine: rent, escrow, tax pocket, return, record, trust score.
// Mock providers (zamtel, zra) are the swap points for real integrations. Everything is synthetic.
const fs = require("fs"), path = require("path");
const FILE = path.join(__dirname, "data", "db.json");
const base = require("./config.json");
const fresh = () => ({ cfg: { ...base }, dep: "none", payments: [], cash: [], consent: false, pocket: 0, returns: [], record: [], sms: "", smsOpen: false, seen: {}, audit: [], n: 0 });
let db; try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { db = fresh(); }
const save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(db, null, 1)); };
const log = (actor, what) => db.audit.unshift({ t: new Date().toISOString(), actor, what });
const period = () => new Date().toLocaleString("en-GB", { month: "short", year: "numeric" });
const money = n => "K" + Math.round(n).toLocaleString("en-US");

// ---- mock providers (replace with Zamtel Kwacha / ZRA TaxOnline clients) ----
const zamtel = { charge({ fail }) { return { providerRef: "ZK-" + (100200 + ++db.n), status: fail ? "failed" : "settled" }; } };
const zra = { submit() { return { ref: "MOCK-ZRA-" + (88400 + db.returns.length + 1) }; } };

// ---- money rules ----
const digital = () => db.payments.filter(p => p.what === "Rent" && p.st === "settled" && p.period === period()).reduce((a, p) => a + p.amt, 0);
const cashSum = () => db.cash.filter(p => p.period === period()).reduce((a, p) => a + p.amt, 0);
const total = () => digital() + cashSum();
const taxDue = () => Math.max(0, total() - db.cfg.nilMonthly) * db.cfg.rate;
const syncPocket = () => { const t = total(); db.pocket = db.returns.some(r => r.m === period()) ? 0 : (t ? taxDue() * digital() / t : 0); };
const need = (ok, msg) => { if (!ok) throw new Error(msg); };

// ---- listing trust score (rules first; model for ambiguous cases is a later step) ----
const ROOMS = [
  { n: "Room 4, Banda House", rent: 1200, d: "0.4 km", age: 3, dup: false, ver: true },
  { n: "Self-contained, Kabwe Rd", rent: 1350, d: "0.9 km", age: 12, dup: false, ver: true },
  { n: "Single room, Mine Lane", rent: 450, d: "0.6 km", age: 5, dup: true, ver: false },
  { n: "Shared 2-bed, Chilenje Rd", rent: 1100, d: "1.2 km", age: 64, dup: false, ver: false }
];
function rooms() { return ROOMS.map(r => { let s = 100; const f = [];
  if (r.age > 30) { s -= 25; f.push(`not confirmed available for ${r.age} days`); }
  if (r.rent < 720 || r.rent > 1920) { s -= 30; f.push("rent far outside local range"); }
  if (r.dup) { s -= 35; f.push("photo matches another listing"); }
  return { ...r, score: s, flags: f }; }); }

const closed = () => db.returns.some(r => r.m === period());
const openPeriod = () => need(!closed(), "Period already filed; amendments are not supported in this demo.");
const actions = {
  deposit() { need(db.dep === "none", "Deposit already paid.");
    const r = zamtel.charge({}); db.seen[r.providerRef] = 1; db.dep = "held";
    db.payments.push({ id: r.providerRef, what: "Deposit", who: "Chanda M.", amt: db.cfg.depositAmount, st: "held", period: "-" });
    log("student", "Deposit " + r.providerRef + " held in escrow"); },
  release() { need(db.dep === "held", "No deposit in escrow to release.");
    db.dep = "released"; db.payments.find(p => p.what === "Deposit").st = "released"; log("student", "Move-in confirmed, deposit released"); },
  rent({ fail }) { openPeriod(); need(db.dep === "released", "Confirm move-in before paying rent.");
    const r = zamtel.charge({ fail }); db.seen[r.providerRef] = 1;
    db.payments.push({ id: r.providerRef, what: "Rent", who: "Mr M. (sponsor)", amt: db.cfg.rentAmount, st: r.status, period: period() });
    syncPocket(); log("sponsor", "Rent " + r.providerRef + " " + r.status);
    return r.status === "failed" ? "Payment failed at the provider. No receipt issued and nothing recorded." : undefined; },
  cash() { openPeriod(); need(db.dep === "released", "Confirm move-in first.");
    db.cash.push({ id: "CASH-" + (db.cash.length + 1), what: "Rent", who: "Tenant B", amt: db.cfg.rentAmount, st: "logged", src: "self-reported", period: period() });
    syncPocket(); log("landlord", "Cash rent logged (self-reported)"); },
  replay() { const p = [...db.payments].reverse().find(x => x.what !== "Adjustment"); need(p, "No payment to replay.");
    log("provider", "Duplicate notification for " + p.id + " ignored"); return `Duplicate notification for ${p.id} ignored. One payment record kept.`; },
  reverse() { openPeriod(); const p = [...db.payments].reverse().find(x => x.what === "Rent" && x.st === "settled" && x.period === period()); need(p, "No settled rent to reverse.");
    p.st = "reversed"; db.payments.push({ id: p.id + "-ADJ", what: "Adjustment", who: p.who, amt: -p.amt, st: "adjustment", period: p.period });
    syncPocket(); log("provider", p.id + " reversed; original kept, adjustment added"); },
  prompt() { openPeriod(); need(total() > 0, "No rent recorded yet.");
    const d = taxDue(), short = Math.max(0, d - db.pocket);
    db.sms = `TengaStay: ${period()} rent recorded ${money(total())} (digital ${money(digital())}, cash self-reported ${money(cashSum())}).\nTax due after nil band: ${money(d)}.\nSaved in your pocket: ${money(db.pocket)}${short > 0 ? "; top up " + money(short) + "." : "."}\nReply 1 to file and pay, 2 to review.`;
    db.smsOpen = true; log("system", "Filing prompt sent"); },
  file() { openPeriod(); need(db.smsOpen, "Send the filing prompt first.");
    const short = Math.max(0, taxDue() - db.pocket), r = zra.submit();
    db.returns.push({ m: period(), rent: total(), tax: taxDue(), ref: r.ref, topup: short });
    db.record.push({ m: period(), rent: total(), digital: digital(), cash: cashSum() });
    db.sms += `\n\n> 1\nFiled. Mock ZRA ref ${r.ref}. Record month added.` + (short > 0 ? ` Top-up ${money(short)} taken from wallet.` : "");
    db.pocket = 0; db.smsOpen = false; log("landlord", "Return filed " + r.ref); },
  config({ nilMonthly, rate }) { openPeriod(); need(Number.isFinite(nilMonthly) && Number.isFinite(rate) && nilMonthly >= 0 && rate >= 0 && rate <= 1, "Enter a nil band of 0 or more and a rate between 0 and 100%.");
    db.cfg.nilMonthly = +nilMonthly; db.cfg.rate = +rate; syncPocket(); log("admin", "Tax settings changed"); },
  consent({ enabled }) { need(typeof enabled === "boolean", "Invalid consent"); db.consent = enabled; log("landlord", enabled ? "Lender sharing consent granted" : "Lender sharing consent withdrawn"); },
  reset() { db = fresh(); log("admin", "Demo reset"); }
};
const view = () => ({ consent: !!db.consent, cfg: db.cfg, dep: db.dep, payments: db.payments, cash: db.cash, pocket: db.pocket, returns: db.returns, record: db.record,
  sms: db.sms, smsOpen: db.smsOpen, audit: db.audit.slice(0, 8), period: period(), rooms: rooms(),
  totals: { digital: digital(), cash: cashSum(), total: total(), taxDue: taxDue() } });
const run = (name, body) => { const n = actions[name](body || {}); if (["rent","cash","reverse","config"].includes(name)) { db.smsOpen = false; db.sms = "Records changed. Generate a fresh filing prompt."; } save(); return n; };
module.exports = { view, run, has: n => Object.hasOwn(actions,n) };
