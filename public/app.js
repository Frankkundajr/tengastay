"use strict";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const money = value => "K" + Number(value || 0).toLocaleString("en-ZM", { maximumFractionDigits: 2 });
const state = { data: null, role: "tenant", room: null, busy: false };
const roles = {
  tenant: { name: "Tenant", title: "Find a room near campus.", copy: "Compare student rooms, arrange a viewing and track your booking and rent.", pages: ["overview", "listings", "rent"], home: "overview" },
  landlord: { name: "Landlord", title: "Manage your rentals in one place.", copy: "Handle enquiries, track rent and prepare your monthly return.", pages: ["overview", "manage", "rent", "returns", "records", "settings"], home: "overview" },
  sponsor: { name: "Sponsor", title: "Support a student’s rent.", copy: "Review the booked property, pay the current rent and keep a receipt.", pages: ["overview", "rent"], home: "overview" },
  zra: { name: "ZRA", pages: ["integration"], home: "integration" },
  zamtel: { name: "Zamtel", pages: ["integration"], home: "integration" },
  lender: { name: "Lender", pages: ["records"], home: "records" }
};
const statusNames = { none: "Not started", held: "In escrow", released: "Released", refunded: "Refunded", pending: "Pending", settled: "Settled", failed: "Failed", reversed: "Reversed", adjustment: "Adjustment", logged: "Self-reported" };
const label = status => statusNames[status] || status;
const badge = (text, warning = false) => '<span class="badge' + (warning ? ' warning' : '') + '">' + escapeHTML(text) + '</span>';
const button = (text, action, body = {}, disabled = false, style = "secondary") =>
  '<button type="button" class="button button-' + style + '" data-action="' + action + '" data-body="' + escapeHTML(JSON.stringify(body)) + '"' + (disabled ? ' disabled' : '') + '>' + escapeHTML(text) + '</button>';
const link = (text, page) => '<a class="button button-primary" href="#' + page + '">' + escapeHTML(text) + '</a>';
const photo = (room, eager = false) => '<img class="property-photo" src="/images/' + escapeHTML(room.photo || "banda") + '.jpg" alt="' + escapeHTML(room.alt || "Sample student housing") + '" loading="' + (eager ? "eager" : "lazy") + '">';
const propertyName = id => state.data.rooms.find(room => room.id === id)?.n || id;
const booking = () => state.data.rooms.find(room => room.id === state.data.booking);
const rentRows = () => state.data.payments.filter(row => row.what === "Rent" && row.period === state.data.period);
const currentStatus = () => {
  const rent = rentRows();
  return rent.find(row => row.st === "settled" || row.st === "pending") || rent.at(-1);
};

function showNotice(message, error = false) {
  const notice = $("#notice");
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = false;
  const dialog = $("dialog[open]");
  if (dialog) {
    const status = dialog.querySelector(".dialog-notice");
    status.textContent = message;
    status.classList.toggle("error", error);
    status.hidden = false;
  }
  clearTimeout(showNotice.timer);
  showNotice.timer = setTimeout(() => { notice.hidden = true; }, 5500);
}

async function runAction(action, body = {}) {
  if (state.busy) return false;
  state.busy = true;
  try {
    const response = await fetch("/api/" + encodeURIComponent(action), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not complete this step.");
    const { notice, ...data } = result;
    state.data = data;
    render();
    showNotice(notice || ({
      enquire: "Viewing request sent.", reply: "Viewing time offered to the tenant.", vacancy: "Availability updated.",
      deposit: "Deposit held in simulated escrow.", release: "Move-in confirmed. The deposit has been released.",
      rent: "Payment recorded. Check the status below.", settle: "Payment confirmed. A receipt is now available.",
      cash: "Cash rent logged as self-reported.", reminder: "Demo reminder sent to the tenant and sponsor.",
      prompt: "Filing prompt ready for review.", review: "Filing summary opened.", file: "Mock return filed. Rental record updated.",
      consent: "Sharing preference updated.", refund: "Demo deposit refunded.", publish: "Sample listing published."
    })[action] || "Workspace updated.");
    return true;
  } catch (error) {
    showNotice(error.message, true);
    return false;
  } finally {
    state.busy = false;
  }
}

function renderRooms() {
  if (!state.data) return;
  const query = $("#room-search").value.trim().toLowerCase();
  const budget = $("#budget-filter").value;
  const type = $("#type-filter").value;
  const amenity = $("#amenity-filter").value;
  const fresh = $("#availability-filter").value === "fresh";
  const filtered = state.data.rooms.filter(room =>
    (!query || (room.n + " Northrise Ndola " + room.d + " " + room.amenities.join(" ")).toLowerCase().includes(query)) &&
    (budget === "" || room.rent <= Number(budget)) && (!fresh || room.available && room.age <= 30) &&
    (!type || room.type === type) && (!amenity || room.amenities.includes(amenity))
  );
  $("#result-count").textContent = filtered.length + (filtered.length === 1 ? " sample room" : " sample rooms") + " near Northrise University, Ndola";
  $("#room-list").innerHTML = filtered.length ? filtered.map(room =>
    '<article class="room-card photo-card">' + photo(room) + '<div class="room-body">' +
    '<div class="room-top"><div><h2>' + escapeHTML(room.n) + '</h2><p>' + escapeHTML(room.type) + ' · ' + escapeHTML(room.d) + ' from campus</p></div>' +
    '<div class="room-rent">' + money(room.rent) + '<small> /mo</small></div></div>' +
    '<div class="room-meta">' + badge(room.available ? "Available" : "Unavailable", !room.available) +
    badge(room.ver ? "Details checked" : "Unverified", !room.ver) + '</div>' +
    '<div class="score-row"><span class="score">Trust score ' + room.score + '/100</span><span class="score-meter"><span style="width:' + room.score + '%"></span></span></div>' +
    '<button class="button button-primary" data-room="' + escapeHTML(room.id) + '">View room</button></div></article>'
  ).join("") : '<p class="empty-state">No rooms match these filters. Try a higher budget or fewer preferences.</p>';
}

function renderRoomDetail() {
  const room = state.data.rooms.find(item => item.id === state.room);
  if (!room) return;
  const enquiry = state.data.enquiries.find(item => item.id === room.id);
  const eligible = room.available && room.ver && room.age <= 30;
  const hasBooking = ["held", "released"].includes(state.data.dep);
  const enquiryText = enquiry?.status === "Viewing offered" ? "Viewing offered · " + (enquiry.slot || "Time to be arranged") : enquiry?.status;
  $("#room-detail").innerHTML = photo(room, true) +
    '<div class="detail-body"><p class="eyebrow">' + escapeHTML(room.id) + ' · SAMPLE PROPERTY</p><h2 id="room-detail-title">' + escapeHTML(room.n) + '</h2>' +
    '<p>' + escapeHTML(room.description) + '</p><p>' + escapeHTML(room.landlord) + ' · ' + escapeHTML(room.d) + ' from Northrise University</p>' +
    '<div class="breakdown-row"><span>Monthly rent</span><strong>' + money(room.rent) + '</strong></div>' +
    '<div class="breakdown-row"><span>Escrow deposit</span><strong>' + money(room.deposit) + '</strong></div>' +
    '<div class="room-meta">' + room.amenities.map(amenity => badge(amenity)).join("") + '</div>' +
    '<p><strong>Trust score ' + room.score + '/100.</strong> Availability ' + (room.age === 0 ? "checked today." : "checked " + room.age + " days ago.") + '</p>' +
    (room.flags.length ? '<ul class="room-flag">' + room.flags.map(flag => '<li>' + escapeHTML(flag) + '</li>').join("") + '</ul>' : '') +
    (enquiryText ? '<p class="status-message">' + escapeHTML(enquiryText) + '</p>' : '') +
    '<div class="button-stack">' + button("Request a viewing", "enquire", { id: room.id }, !!enquiry || !room.available) +
    (hasBooking ? link("Open current booking", "rent") : button("Review deposit", "review-deposit", { id: room.id }, !eligible, "primary")) +
    '</div>' + (!eligible ? '<p class="small-note">Deposit booking requires an available room with recently checked details.</p>' : '') +
    '<p class="small-note">The score uses listing checks, availability, price and duplicate-photo signals. Photo is illustrative.</p></div>';
}

function step(number, title, text, controls = "") {
  return '<div class="flow-step"><span class="step-number">' + number + '</span><div><strong>' + title + '</strong><p>' + text + '</p></div><div class="button-stack">' + controls + '</div></div>';
}

function table(headers, rows, empty) {
  if (!rows.length) return '<p class="empty-state">' + escapeHTML(empty) + '</p>';
  return '<div class="table-wrap"><table><thead><tr>' + headers.map(header => '<th>' + escapeHTML(header) + '</th>').join("") +
    '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>';
}

function paymentsTable(rows, receipts = false) {
  return table(["Reference", "Property", "Type", "Payer", "Period", "Amount", "Status", ...(receipts ? ["Receipt"] : [])],
    [...rows].reverse().map(row => [
      escapeHTML(row.id), escapeHTML(propertyName(row.property)), escapeHTML(row.what), escapeHTML(row.who), escapeHTML(row.period),
      money(row.amt), '<span class="state-pill ' + escapeHTML(row.st) + '">' + escapeHTML(label(row.st)) + '</span>',
      ...(receipts ? [row.what === "Rent" && row.st === "settled" || row.what === "Deposit" && ["held", "released"].includes(row.st)
        ? '<button class="button button-quiet" data-receipt="' + escapeHTML(row.id) + '">View receipt</button>' : "—"] : [])
    ]), "No payments recorded yet.");
}

function renderRent() {
  const d = state.data;
  const room = booking();
  const role = state.role;
  const sponsor = role === "sponsor";
  const landlord = role === "landlord";
  const payment = currentStatus();
  const payable = d.dep === "released" && !d.closed && !["settled", "pending"].includes(payment?.st);
  $("#rent-title").textContent = sponsor ? "Sponsor rent payment" : landlord ? "Rent collection" : "Booking & rent";
  $("#rent-lead").textContent = d.period + " · Zamtel Kwacha simulation";
  if (!room || d.dep === "refunded") {
    $("#rent-workspace").innerHTML = '<article class="panel"><h2>' + (d.dep === "refunded" ? "Deposit refunded" : "No active booking") +
      '</h2><p>' + (sponsor ? "A tenant must book a room and confirm move-in before sponsor rent is payable." :
        landlord ? "Rent collection starts once a tenant books a room and confirms move-in." : "Choose a room to start a booking and review its deposit.") +
      '</p>' + (role === "tenant" ? link("Browse rooms", "listings") : "") + '</article>' +
      (d.payments.length && !sponsor ? '<article class="panel table-panel"><h2>Payment history</h2>' + paymentsTable(d.payments, true) + '</article>' : "");
    return;
  }
  const summary = '<article class="panel booking-card">' + photo(room) + '<div><p class="eyebrow">' + escapeHTML(room.id) +
    '</p><h2>' + escapeHTML(room.n) + '</h2><p>' + escapeHTML(room.landlord) + '</p>' +
    '<div class="breakdown-row"><span>Monthly rent</span><strong>' + money(room.rent) + '</strong></div>' +
    '<div class="breakdown-row"><span>Deposit</span><strong>' + money(room.deposit) + ' · ' + label(d.dep) + '</strong></div></div></article>';
  const rentText = d.closed ? "This rental period is filed." : payment?.st === "pending" ? "Awaiting provider confirmation. A receipt will appear after settlement." :
    payment?.st === "settled" ? "This month’s rent is confirmed." : payment?.st === "failed" ? "The last attempt failed. You can retry." :
    payment?.st === "reversed" ? "The payment was reversed. Rent is payable again." : "Monthly rent is payable after move-in.";
  const pay = button("Review rent payment", "review-rent", { payer: sponsor ? "sponsor" : "tenant" }, !payable, "primary");
  const steps = landlord ?
    step(1, "Move-in", d.dep === "released" ? "Tenant confirmed move-in." : "Waiting for the tenant to confirm move-in.") +
    step(2, "Send a reminder", d.reminder ? "A reminder was sent for this period." : rentText, button("Send demo reminder", "reminder", {}, !payable || d.reminder)) +
    step(3, "Record cash", "Cash is listed separately as self-reported rent from another sample tenant.", button("Log sample cash rent", "cash", {}, d.dep !== "released" || d.closed || d.cash.some(row => row.period === d.period))) :
    sponsor ? step(1, "Confirm the room and rent period", escapeHTML(room.n) + " · " + escapeHTML(d.period)) +
    step(2, "Pay as sponsor", rentText, pay) + step(3, "Keep your receipt", "A confirmed sponsor payment appears in your payment history.") :
    step(1, "Protected deposit", "Your simulated deposit payment is linked to this room.") +
    step(2, "Confirm move-in", d.dep === "held" ? "Confirm after receiving your keys, or cancel for a demo refund." : "Move-in confirmed. Deposit released.",
      d.dep === "held" ? button("Confirm move-in", "release", {}, false, "primary") + button("Cancel & refund", "refund", {}, false, "quiet") : "") +
    step(3, "Pay monthly rent", rentText, pay) + step(4, "Keep your receipt", "Confirmed rent receipts are available in payment history.");
  $("#rent-workspace").innerHTML = '<div class="content-grid">' + summary + '<article class="panel"><h2>' +
    (sponsor ? "Pay for this tenancy" : landlord ? "Manage this period" : "Your booking steps") + '</h2>' + steps + '</article></div>' +
    (d.reminder && !landlord ? '<p class="status-message">Your landlord sent a rent reminder for ' + escapeHTML(d.period) + '.</p>' : '') +
    '<article class="panel table-panel"><h2>Payment history</h2>' +
    paymentsTable(sponsor ? d.payments.filter(row => row.who.includes("(sponsor)")) : landlord ? [...d.payments, ...d.cash] : d.payments, true) + '</article>';
}

function renderManage() {
  const d = state.data;
  $("#manage-list").innerHTML = d.rooms.map(room => {
    const enquiry = d.enquiries.find(item => item.id === room.id);
    return '<article class="room-card photo-card">' + photo(room) + '<div class="room-body"><h2>' + escapeHTML(room.n) + '</h2><p>' +
      escapeHTML(room.landlord) + ' · ' + escapeHTML(room.id) + ' · ' + money(room.rent) + '/mo</p><div class="room-meta">' +
      badge(room.available ? "Available" : "Unavailable", !room.available) + badge(room.age + " days since check") + '</div>' +
      '<div class="breakdown-row"><span>Viewing enquiry</span><strong>' + escapeHTML(enquiry?.slot || enquiry?.status || "None") + '</strong></div>' +
      '<div class="button-stack">' + button("Confirm vacancy", "vacancy", { id: room.id, available: true }) +
      button("Mark unavailable", "vacancy", { id: room.id, available: false }, !room.available, "quiet") + '</div>' +
      (enquiry?.status === "Requested" && room.available ? '<form class="viewing-form" data-viewing="' + escapeHTML(room.id) +
        '"><label>Offer a viewing time<input type="datetime-local" name="slot" required></label><button class="button button-primary">Send offer</button></form>' : "") + '</div></article>';
  }).join("");
}

function renderReturns() {
  const d = state.data;
  const due = d.totals.taxDue;
  const topup = Math.max(0, due - d.pocket);
  $("#return-tax").textContent = money(due);
  $("#return-pocket").textContent = money(d.pocket);
  $("#tax-progress").style.width = (due ? d.pocket / due * 100 : 0) + "%";
  $("#filing-summary").textContent = d.closed ? d.period + " filed · " + d.returns.find(row => row.m === d.period).ref :
    "Recorded rent " + money(d.totals.total) + " · wallet top-up " + money(topup);
  $("#sms-preview").textContent = d.sms || "No filing prompt generated yet.";
  $('[data-action="prompt"]').disabled = d.closed || !d.totals.total;
  $('[data-action="review"]').disabled = !d.smsOpen;
  $('[data-action="review-file"]').disabled = !d.smsOpen || !d.smsReviewed || currentStatus()?.st === "pending";
  $("#return-rows").innerHTML = d.returns.length ? [...d.returns].reverse().map(row => '<tr>' +
    [row.m, propertyName(row.property), money(row.rent), money(row.tax), row.ref, money(row.topup)].map(value => '<td>' + escapeHTML(value) + '</td>').join("") + '</tr>').join("") :
    '<tr><td colspan="6">No returns filed yet.</td></tr>';
}

function recordTable(rows, includeProperty) {
  return table(["Period", ...(includeProperty ? ["Property"] : []), "Confirmed digital", "Self-reported cash", "Total"],
    [...rows].reverse().map(row => [escapeHTML(row.m), ...(includeProperty ? [escapeHTML(propertyName(row.property))] : []),
      money(row.digital), money(row.cash), money(row.rent)]), "No filed rental periods yet.");
}

function renderRecords() {
  const d = state.data;
  const lender = state.role === "lender";
  $("#record-title").textContent = lender ? "Lender rental-income review" : "Rental-income record";
  $("#record-lead").textContent = lender ? "PAMO-style demo · Filed monthly totals shared by the landlord." : "Review your filed rental income and manage sharing with the sample lender.";
  $("#record-table").innerHTML = lender && !d.consent ? '<p class="empty-state">Access locked. Ask the landlord to grant consent from their Rental record workspace.</p>' :
    recordTable(d.record, !lender);
  $("#record-extras").hidden = lender;
  $("#consent-toggle").checked = d.consent;
  $("#lender-preview").textContent = d.consent ? "Sharing enabled for " + d.record.length + " filed period(s). You can withdraw access here." :
    "Sharing is off. A lender can only see filed monthly totals after you grant consent.";
}

function renderIntegration() {
  const d = state.data;
  const zra = state.role === "zra";
  $("#integration-title").textContent = zra ? "ZRA filing review" : "Zamtel Kwacha operations";
  $("#integration-copy").textContent = zra ? "Northrise campus area, Ndola · Voluntary mock submissions and recorded income." :
    "Simulated payment operations for deposits and rent.";
  if (zra) {
    const filed = d.record.filter(row => row.m === d.period);
    $("#integration-content").innerHTML = '<div class="stat-grid">' +
      stat("Filed returns", filed.length) + stat("Confirmed digital", money(filed.reduce((sum, row) => sum + row.digital, 0))) +
      stat("Self-reported cash", money(filed.reduce((sum, row) => sum + row.cash, 0))) + '</div>' +
      '<article class="panel table-panel"><h2>Submitted monthly returns</h2><p>Includes only voluntarily filed demo records from this campus area.</p>' +
      table(["Period", "Property", "Landlord", "Digital", "Cash", "Mock tax", "Reference"], [...d.returns].reverse().map(row => {
        const record = d.record.find(item => item.m === row.m && item.property === row.property);
        return [escapeHTML(row.m), escapeHTML(propertyName(row.property)), escapeHTML(row.landlord), money(record?.digital), money(record?.cash), money(row.tax), escapeHTML(row.ref)];
      }), "No landlord has filed a mock return yet.") + '</article>';
    return;
  }
  const rent = currentStatus();
  const payments = d.payments.filter(row => row.what !== "Adjustment");
  const confirmed = payments.filter(row => row.st === "settled" || row.st === "released" || row.st === "held");
  $("#integration-content").innerHTML = '<div class="stat-grid">' + stat("Payment attempts", payments.length) +
    stat("Awaiting confirmation", payments.filter(row => row.st === "pending").length) +
    stat("Confirmed rent", money(d.totals.digital)) + stat("Confirmed payments", confirmed.length) + '</div>' +
    '<article class="panel table-panel"><h2>Payment operations</h2><p>Resolve a pending payment, replay a notification or reverse settled rent.</p><div class="button-stack">' +
    button("Confirm pending rent", "settle", {}, rent?.st !== "pending" || d.closed, "primary") +
    button("Replay latest notification", "replay", {}, !payments.length) +
    button("Reverse settled rent", "reverse", {}, rent?.st !== "settled" || d.closed, "quiet") + '</div>' +
    paymentsTable(d.payments) + '</article><article class="panel table-panel"><h2>Recent provider events</h2>' +
    table(["Time", "Actor", "Event"], d.audit.filter(row => row.actor === "provider").map(row =>
      [escapeHTML(new Date(row.t).toLocaleString()), escapeHTML(row.actor), escapeHTML(row.what)]), "No provider events yet.") + '</article>';
}

function stat(title, value) {
  return '<article class="stat-card"><div class="stat-label">' + title + '</div><div class="stat-value">' + value + '</div></article>';
}

function renderOverview() {
  const d = state.data;
  const role = roles[state.role];
  if (!role.title) return;
  const room = booking();
  const landlord = state.role === "landlord";
  const sponsor = state.role === "sponsor";
  $("#welcome-eyebrow").textContent = role.name.toUpperCase() + " WORKSPACE";
  $("#welcome-title").textContent = role.title;
  $("#welcome-copy").textContent = role.copy;
  $("#period-label").textContent = d.period;
  $("#overview-stats").innerHTML = landlord ? stat("Rent recorded", money(d.totals.total)) + stat("Sunga tax pocket", money(d.pocket)) +
    stat("Open enquiries", d.enquiries.filter(row => row.status === "Requested").length) :
    stat("Booking", label(d.dep)) + stat("Current rent", room && d.dep !== "refunded" ? money(room.rent) : "—") +
    stat("Payment status", label(currentStatus()?.st || "none"));
  const next = landlord ? ["Manage properties", "Confirm vacancies and offer viewing times.", "manage", "Open properties"] :
    sponsor ? ["Review rent for this month", "See the student's booking and current payment status.", "rent", "Open sponsor rent"] :
      room && d.dep !== "refunded" ? ["Continue your booking", room.n, "rent", "Open booking"] :
        ["Explore rooms near Northrise", "Compare rent, amenities and listing details.", "listings", "Browse rooms"];
  $("#next-title").textContent = next[0];
  $("#next-copy").textContent = next[1];
  $("#next-link").href = "#" + next[2];
  $("#next-link").textContent = next[3];
  $("#overview-secondary").innerHTML = landlord ?
    '<h2>This month’s rent</h2><div class="breakdown-row"><span>Confirmed digital</span><strong>' + money(d.totals.digital) +
    '</strong></div><div class="breakdown-row"><span>Cash · self-reported</span><strong>' + money(d.totals.cash) +
    '</strong></div>' + link("Review Sunga tax pocket", "returns") :
    '<h2>' + (sponsor ? "Sponsor payment steps" : "From search to move-in") + '</h2>' +
    (sponsor ? step(1, "Review the tenancy", "Check the property and rent period.") + step(2, "Pay and track status", "Open a receipt after confirmation.") :
      step(1, "Find a room and request a viewing", "Review the room photos, amenities and listing checks.") +
      step(2, "Book and confirm move-in", "Pay the protected demo deposit, then confirm once you have the keys."));
}

function navigate() {
  const role = roles[state.role];
  const requested = location.hash.slice(1);
  const sectionId = role.pages.includes(requested) ? requested : role.home;
  if (sectionId !== requested) history.replaceState(null, "", "#" + sectionId);
  $$(".page-section").forEach(section => section.classList.toggle("active", section.id === sectionId));
  $$(".nav-link").forEach(item => {
    const id = item.hash.slice(1);
    item.hidden = !role.pages.includes(id);
    item.classList.toggle("active", id === sectionId);
    if (id === sectionId) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  $("#current-section").textContent = $("#" + sectionId).dataset.title;
  $(".sidebar").classList.remove("open");
  $("#menu-toggle").setAttribute("aria-expanded", "false");
  if ($("#room-dialog").open && sectionId !== "listings") $("#room-dialog").close();
  if (state.section && state.section !== sectionId) window.scrollTo(0, 0);
  state.section = sectionId;
}

function render() {
  renderOverview();
  renderRooms();
  renderRoomDetail();
  renderRent();
  renderManage();
  renderReturns();
  renderRecords();
  if (["zra", "zamtel"].includes(state.role)) renderIntegration();
  $("#nil-monthly").value = state.data.cfg.nilMonthly;
  $("#tax-rate").value = Number(state.data.cfg.rate) * 100;
}

function openDialog(title, content, action, body) {
  $("#flow-dialog-title").textContent = title;
  $("#flow-dialog-body").innerHTML = content;
  const confirm = $("#confirm-flow");
  confirm.hidden = !action;
  confirm.dataset.action = action || "";
  confirm.dataset.body = JSON.stringify(body || {});
  $("#flow-dialog .dialog-notice").hidden = true;
  $("#flow-dialog").showModal();
}

function reviewPayment(action, body) {
  const deposit = action === "review-deposit";
  const room = deposit ? state.data.rooms.find(item => item.id === body.id) : booking();
  if (!room) return;
  if ($("#room-dialog").open) $("#room-dialog").close();
  const outcomes = !deposit ? '<label class="dialog-label">Demo provider outcome<select id="payment-outcome"><option value="settled">Confirm immediately</option><option value="pending">Wait for confirmation</option><option value="failed">Simulate failure</option></select></label>' : '';
  openDialog(deposit ? "Review protected deposit" : "Review rent payment",
    '<p><strong>' + escapeHTML(room.n) + '</strong> · ' + escapeHTML(room.landlord) + '</p><p>' +
    (deposit ? "The deposit is held in simulated escrow until move-in is confirmed." : "Rent period · " + escapeHTML(state.data.period)) +
    '</p><div class="breakdown-row"><span>Amount via Zamtel Kwacha</span><strong>' + money(deposit ? room.deposit : room.rent) +
    '</strong></div>' + outcomes, deposit ? "deposit" : "rent", body);
}

document.addEventListener("click", async event => {
  if (!state.data) return;
  const roomButton = event.target.closest("[data-room]");
  if (roomButton) {
    state.room = roomButton.dataset.room;
    renderRoomDetail();
    $("#room-dialog .dialog-notice").hidden = true;
    $("#room-dialog").showModal();
    return;
  }
  const receipt = event.target.closest("[data-receipt]");
  if (receipt) {
    const row = state.data.payments.find(item => item.id === receipt.dataset.receipt);
    if (!row) return;
    openDialog("Simulated " + row.what.toLowerCase() + " receipt",
      [["Reference", row.id], ["Property", propertyName(row.property) + " · " + row.property], ["Landlord", row.landlord],
        ["Payer", row.who], ["Rent period", row.period], ["Amount", money(row.amt)], ["Status", label(row.st)]]
        .map(([title, value]) => '<div class="breakdown-row"><span>' + title + '</span><strong>' + escapeHTML(value) + '</strong></div>').join(""));
    return;
  }
  const control = event.target.closest("[data-action]");
  const action = control?.dataset.action;
  if (!action) return;
  const body = JSON.parse(control.dataset.body || "{}");
  if (action === "review-deposit" || action === "review-rent") return reviewPayment(action, body);
  if (action === "review-file") {
    const d = state.data;
    return openDialog("Confirm mock filing", '<p>' + escapeHTML(d.period) + ' · Recorded rent ' + money(d.totals.total) +
      '</p><div class="breakdown-row"><span>Estimated tax</span><strong>' + money(d.totals.taxDue) +
      '</strong></div><div class="breakdown-row"><span>Demo wallet top-up</span><strong>' + money(Math.max(0, d.totals.taxDue - d.pocket)) +
      '</strong></div><p>Filing locks this period and adds it to the rental-income record.</p>', "file");
  }
  if (action === "reset" && !confirm("Reset all saved demo data?")) return;
  if (action === "rent") {
    const outcome = $("#payment-outcome").value;
    body.fail = outcome === "failed";
    body.pending = outcome === "pending";
  }
  if (await runAction(action, body)) {
    if ($("#flow-dialog").open) $("#flow-dialog").close();
    if (action === "deposit") location.hash = "rent";
  }
});

document.addEventListener("submit", event => {
  const form = event.target;
  if (form.matches("[data-viewing]")) {
    event.preventDefault();
    const [date, time] = new FormData(form).get("slot").split("T");
    runAction("reply", { id: form.dataset.viewing, slot: date + " at " + time + " CAT" });
  }
});
$("#publish-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = Object.fromEntries(new FormData(form));
  body.rent = Number(body.rent);
  body.deposit = Number(body.deposit);
  if (await runAction("publish", body)) form.reset();
});
$("#room-search").addEventListener("input", renderRooms);
$("#budget-filter").addEventListener("input", renderRooms);
for (const selector of ["#availability-filter", "#type-filter", "#amenity-filter"]) {
  $(selector).addEventListener("change", renderRooms);
}
$("#role-select").addEventListener("change", event => {
  state.role = event.target.value;
  state.room = null;
  if ($("#flow-dialog").open) $("#flow-dialog").close();
  if (state.data) render();
  history.replaceState(null, "", "#" + roles[state.role].home);
  navigate();
});
$("#consent-toggle").addEventListener("change", async event => {
  if (!await runAction("consent", { enabled: event.target.checked })) event.target.checked = state.data.consent;
});
$("#config-form").addEventListener("submit", event => {
  event.preventDefault();
  runAction("config", { nilMonthly: Number($("#nil-monthly").value), rate: Number($("#tax-rate").value) / 100 });
});
$("#menu-toggle").addEventListener("click", event => {
  event.currentTarget.setAttribute("aria-expanded", String($(".sidebar").classList.toggle("open")));
});
window.addEventListener("hashchange", navigate);

(async () => {
  try {
    const response = await fetch("/api/state");
    if (!response.ok) throw new Error("Could not load the workspace.");
    state.data = await response.json();
    render();
    navigate();
  } catch (error) {
    showNotice(error.message, true);
  }
})();
