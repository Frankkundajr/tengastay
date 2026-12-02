"use strict";
// TengaStay engine: rent, escrow, tax pocket, return, record, trust score.
// Mock providers (zamtel, zra) are the swap points for real integrations. Everything is synthetic.
const fs = require("fs"), path = require("path");
const FILE = process.env.TENGASTAY_DATA_FILE || path.join(__dirname, "data", "db.json");
const base = require("./config.json");
const fresh = () => ({ cfg: { ...base }, dep: "none", payments: [], cash: [], pocket: 0, returns: [], record: [], sms: "", smsOpen: false, seen: {}, audit: [], n: 0 });
const neutralPropertyId = id => id.replace(/\bNR-(?=\d{4}\b|P\d+\b)/g, "TS-");
function loadState() {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(FILE, "utf8")); }
  catch { return fresh(); }

  saved.cfg.property = neutralPropertyId(saved.cfg.property || base.property);
  if (saved.booking) saved.booking = neutralPropertyId(saved.booking);
  if (saved.listings) {
    saved.listings = Object.fromEntries(Object.entries(saved.listings)
      .map(([id, listing]) => [neutralPropertyId(id), listing]));
  }
  for (const room of [...(saved.published || []), ...(saved.enquiries || [])]) {
    room.id = neutralPropertyId(room.id);
  }
  for (const row of [...saved.payments, ...saved.cash, ...saved.returns, ...saved.record]) {
    if (row.property) row.property = neutralPropertyId(row.property);
  }
  for (const event of saved.audit) event.what = neutralPropertyId(event.what);
  return saved;
}
let db = loadState();
const save = () => { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(db, null, 1)); };
const log = (actor, what) => db.audit.unshift({ t: new Date().toISOString(), actor, what });
const period = () => new Date().toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "Africa/Lusaka" });
const money = n => "K" + n.toLocaleString("en-ZM", { maximumFractionDigits: 2 });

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
  { id: base.property, n: "Room 4, Banda House", landlord: base.landlord, rent: 1200, deposit: 1500, age: 3, dup: false, ver: true, photo: "banda", alt: "Illustration of a cream boarding house with a shaded veranda", amenities: ["Wi-Fi", "Shared kitchen", "Furnished"], description: "A furnished single room with access to a shared kitchen and shaded outdoor space." },
  { id: "TS-0210", n: "Self-contained, Kabwe Rd", landlord: "Mr Phiri", rent: 1350, deposit: 1350, age: 12, dup: false, ver: true, photo: "kabwe", alt: "Illustration of a private student room with a bed and a desk", amenities: ["Wi-Fi", "Private bathroom", "Study desk"], description: "A private room with its own bathroom and a desk for quiet study." },
  { id: "TS-0324", n: "Single room, Mine Lane", landlord: "Sample agent", rent: 450, deposit: 450, age: 5, dup: true, ver: false, photo: "mine", alt: "Illustration of a modest boarding-house courtyard", amenities: ["Shared bathroom"], description: "A budget single room. Ask the listing contact about internet and viewing arrangements." },
  { id: "TS-0408", n: "Shared 2-bed, Chilenje Rd", landlord: "Sample owner", rent: 1100, deposit: 1100, age: 64, dup: false, ver: false, photo: "shared", alt: "Illustration of a shared student bedroom with two single beds", amenities: ["Shared kitchen", "Furnished"], description: "A bed in a furnished room shared by two students. Check current availability before arranging a viewing." }
];
const ROOM_TYPES = ["Single room", "Self-contained", "Single room", "Shared room"];
function rooms() { return [...ROOMS.map((room, index) => ({ ...room, type: ROOM_TYPES[index] })), ...(db.published || [])].map(seed => { const r = { ...seed, available: true, ...db.listings?.[seed.id] }; let s = 100; const f = [];
  if (!r.ver) { s -= 15; f.push("listing contact unverified"); }
  if (r.age > 30) { s -= 25; f.push(`not confirmed available for ${r.age} days`); }
  if (r.rent < 720 || r.rent > 1920) { s -= 30; f.push("rent far outside local range"); }
  if (r.dup) { s -= 35; f.push("photo matches another listing"); }
  return { ...r, score: s, flags: f }; }); }
const activeRoom = () => rooms().find(r => r.id === (db.booking || base.property));
const enquiries = () => db.enquiries ||= [];
const requireRoom = id => {
  const room = rooms().find(r => r.id === id);
  need(room, "Select a valid sample property.");
  return room;
};
const addProperty = row => ({ property: base.property, landlord: base.landlord, ...row });
const currentRent = () => db.payments.filter(p => p.what === "Rent" && p.period === period());
const pendingRent = () => currentRent().find(p => p.st === "pending");
const settledRent = () => currentRent().filter(p => p.st === "settled").reduce((total, p) => total + p.amt, 0);

const closed = () => db.returns.some(r => r.m === period());
const openPeriod = () => need(!closed(), "Period already filed; amendments are not supported in this demo.");
const actions = {
  publish({ name, type, rent, deposit, description }) {
    need(typeof name === "string" && name.trim() && name.length <= 80 &&
      typeof description === "string" && description.trim() && description.length <= 300 &&
      ROOM_TYPES.includes(type) && Number.isSafeInteger(rent) && rent > 0 &&
      Number.isSafeInteger(deposit) && deposit > 0, "Enter a valid name, room type, description, rent and deposit.");
    const published = db.published ||= [];
    const id = "TS-P" + (published.length + 1);
    published.push({ id, n: name.trim(), type, rent, deposit, description: description.trim(), landlord: base.landlord,
      d: "Distance unconfirmed", age: 0, dup: false, ver: false, photo: "banda",
      alt: "Illustrative boarding house exterior", amenities: [] });
    log("landlord", "Published sample listing " + id);
  },
  enquire({ id }) {
    const room = requireRoom(id);
    need(room.available, "This room is currently unavailable.");
    need(!enquiries().some(e => e.id === id), "A viewing enquiry already exists.");
    enquiries().push({ id, status: "Requested" });
    log("student", "Viewing requested for " + id);
  },
  reply({ id, slot }) {
    const enquiry = enquiries().find(e => e.id === id && e.status === "Requested");
    need(enquiry && requireRoom(id).available, "No open enquiry for an available room.");
    enquiry.status = "Viewing offered";
    if (typeof slot === "string" && slot.length <= 40) enquiry.slot = slot;
    log("landlord", "Viewing offered for " + id);
  },
  vacancy({ id, available }) {
    requireRoom(id);
    need(typeof available === "boolean", "Set an availability value.");
    (db.listings ||= {})[id] = { available, age: 0 };
    log("landlord", id + (available ? " confirmed available" : " marked unavailable"));
  },
  reminder() {
    need(db.dep === "released" && !closed() && !pendingRent() && !settledRent(), "A reminder is available when current rent is unpaid after move-in.");
    need(db.reminder !== period(), "A reminder was already sent this period.");
    db.reminder = period();
    log("landlord", "Rent reminder sent to tenant for " + activeRoom().id);
  },
  deposit({ id }) { need(["none", "refunded"].includes(db.dep), "Deposit already paid.");
    const room = requireRoom(id || base.property);
    need(room.available && room.ver && room.age <= 30, "Choose an available room with checked, recently confirmed details.");
    const r = zamtel.charge({}); db.seen[r.providerRef] = 1; db.dep = "held"; db.booking = room.id;
    db.payments.push({ id: r.providerRef, property: room.id, landlord: room.landlord, what: "Deposit", who: "Chanda (tenant)", amt: room.deposit, st: "held", period: "-" });
    log("student", "Deposit " + r.providerRef + " held in escrow"); },
  release() { need(db.dep === "held", "No deposit in escrow to release.");
    db.dep = "released"; db.payments.find(p => p.what === "Deposit" && p.st === "held").st = "released"; log("student", "Move-in confirmed, deposit released"); },
  refund() {
    need(db.dep === "held", "Only a held deposit can be refunded.");
    const payment = db.payments.find(p => p.what === "Deposit" && p.st === "held");
    payment.st = "refunded";
    db.dep = "refunded";
    log("student", "Booking cancelled; demo deposit " + payment.id + " refunded");
  },
  rent({ fail, pending }) { openPeriod(); need(db.dep === "released", "Confirm move-in before paying rent.");
    need(!pendingRent() && !settledRent(), "This rent is already paid or awaiting provider confirmation.");
    const room = activeRoom();
    const r = zamtel.charge({ fail }); db.seen[r.providerRef] = 1;
    const status = pending ? "pending" : r.status;
    db.payments.push({ id: r.providerRef, property: room.id, landlord: room.landlord, what: "Rent", who: "Chanda (tenant)", amt: room.rent, st: status, period: period() });
    syncPocket(); log("student", "Rent " + r.providerRef + " " + status);
    return status === "failed" ? "Payment failed. No receipt issued. You can try again." : undefined; },
  settle() {
    openPeriod();
    const payment = pendingRent();
    need(payment, "No rent awaiting confirmation.");
    payment.st = "settled";
    syncPocket();
    log("provider", payment.id + " settled");
  },
  cash() { openPeriod(); need(db.dep === "released", "Confirm move-in first.");
    need(!db.cash.some(p => p.period === period()), "Sample cash rent was already logged this period.");
    const room = activeRoom();
    db.cash.push({ id: "CASH-" + (db.cash.length + 1), property: room.id, landlord: room.landlord, what: "Rent", who: "Tenant B", amt: room.rent, st: "logged", src: "self-reported", period: period() });
    syncPocket(); log("landlord", "Cash rent logged (self-reported)"); },
  replay() { const p = [...db.payments].reverse().find(x => x.what !== "Adjustment"); need(p, "No payment to replay.");
    log("provider", "Duplicate notification for " + p.id + " ignored"); return `Duplicate notification for ${p.id} ignored. One payment record kept.`; },
  reverse() { openPeriod(); const p = [...db.payments].reverse().find(x => x.what === "Rent" && x.st === "settled" && x.period === period()); need(p, "No settled rent to reverse.");
    p.st = "reversed"; db.payments.push({ ...p, id: p.id + "-ADJ", what: "Adjustment", amt: -p.amt, st: "adjustment" });
    syncPocket(); log("provider", p.id + " reversed; original kept, adjustment added"); },
  prompt() { openPeriod(); need(total() > 0, "No rent recorded yet.");
    const d = taxDue(), short = Math.max(0, d - db.pocket);
    db.sms = `TengaStay: ${period()} rent recorded ${money(total())} (digital ${money(digital())}, cash self-reported ${money(cashSum())}).\nTax due after nil band: ${money(d)}.\nSaved in your pocket: ${money(db.pocket)}${short > 0 ? "; top up " + money(short) + "." : "."}\nReply 1 to file and pay, 2 to review.`;
    db.smsOpen = true; db.smsReviewed = false; log("system", "Filing prompt sent"); },
  review() {
    need(db.smsOpen, "Generate a fresh filing prompt first.");
    if (!db.smsReviewed) db.sms += "\n\n> 2\nSummary reviewed. Reply 1 to confirm filing.";
    db.smsReviewed = true;
    log("landlord", "Filing summary reviewed");
  },
  file() { openPeriod(); need(db.smsOpen, "Send the filing prompt first.");
    need(!pendingRent(), "Resolve the pending rent payment before filing.");
    const short = Math.max(0, taxDue() - db.pocket), r = zra.submit();
    const room = activeRoom();
    db.returns.push({ m: period(), property: room.id, landlord: room.landlord, rent: total(), tax: taxDue(), ref: r.ref, topup: short });
    db.record.push({ m: period(), property: room.id, landlord: room.landlord, rent: total(), digital: digital(), cash: cashSum() });
    db.sms += `\n\n> 1\nFiled. Mock ZRA ref ${r.ref}. Record month added.` + (short > 0 ? ` Top-up ${money(short)} taken from wallet.` : "");
    db.pocket = 0; db.smsOpen = false; log("landlord", "Return filed " + r.ref); },
  config({ nilMonthly, rate }) { openPeriod(); need(Number.isFinite(nilMonthly) && Number.isFinite(rate) && nilMonthly >= 0 && rate >= 0 && rate <= 1, "Enter a nil band of 0 or more and a rate between 0 and 100%.");
    db.cfg.nilMonthly = +nilMonthly; db.cfg.rate = +rate; syncPocket(); log("admin", "Tax settings changed"); },
  reset() { db = fresh(); log("admin", "Demo reset"); }
};
const view = () => ({ cfg: db.cfg, dep: db.dep, booking: db.dep === "none" ? null : activeRoom().id, reminder: db.reminder === period(), enquiries: db.enquiries || [], closed: closed(),
  payments: db.payments.map(addProperty), cash: db.cash.map(addProperty), pocket: db.pocket, returns: db.returns.map(addProperty), record: db.record.map(addProperty),
  sms: db.sms, smsOpen: db.smsOpen, smsReviewed: !!db.smsReviewed, audit: db.audit.slice(0, 25), period: period(), rooms: rooms(),
  totals: { digital: digital(), cash: cashSum(), total: total(), taxDue: taxDue() } });
const run = (name, body) => { const n = actions[name](body || {}); if (["rent","settle","cash","reverse","config"].includes(name)) { db.smsOpen = false; db.smsReviewed = false; db.sms = "Records changed. Generate a fresh filing prompt."; } save(); return n; };
module.exports = { view, run, has: n => Object.hasOwn(actions,n) };
