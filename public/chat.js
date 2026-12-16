const log = document.getElementById("chatLog");
const form = document.getElementById("chatForm");
const input = document.getElementById("chatInput");
const errorBox = document.getElementById("chatError");
const chipsBox = document.getElementById("chips");
const sendButton = form.querySelector(".send");

const SUGGESTIONS = ["Lagos to Abuja", "Kano to Enugu tomorrow", "My bookings", "I missed my flight"];
const WELCOME =
  "Hi, I'm GateDesk. Type a route to search flights, or say \"my bookings\", \"reschedule 7\" or \"cancel 7\". " +
  "If you miss a flight, say \"I missed my flight\". " +
  "Everything here is sample data, and I always ask you to confirm before changing a booking.";

// Patterns for the assistant's reply lines (see ruleBasedReply in server.js)
const ROUTE_HEAD = /^(?:Flights|Next flights|Other flights) from (.+?) to (.+?)(?: \(Lagos time\))?:$/;
const FLIGHT_LINE = /^(.+?), departs (.+?), (₦[\d,]+), (\d+) seats left \(flight #(\d+)\)$/;
const OPTION_LINE = /^Flight #(\d+): (.+?), departs (.+?), (\d+) seats left$/;
const BOOKING_LINE = /^#(\d+) \[(\w+)\]: (.+?) to (.+?), (.+)$/;
const MISSED_LINE = /^#(\d+): (.+?) to (.+?), (.+?) - (can be rebooked|too late to rebook)$/;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function planeIcon() {
  const wrap = document.createElement("span");
  wrap.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/></svg>';
  return wrap.firstChild;
}

function scrollToEnd() {
  log.scrollTop = log.scrollHeight;
}

function actionButton(label, message, extraClass, onceOnly) {
  const button = el("button", "action " + (extraClass || ""), label);
  button.type = "button";
  if (onceOnly) button.dataset.once = "true";
  button.addEventListener("click", () => send(message));
  return button;
}

function routeHeader(from, to) {
  const route = el("div", "route");
  const trail = el("span", "trail");
  trail.appendChild(planeIcon());
  route.append(el("span", "city", from), trail, el("span", "city", to));
  return route;
}

function passCard(index, airline, from, to, when, price, seats, flightId, button) {
  const pass = el("div", "pass");
  pass.style.setProperty("--i", index);

  const main = el("div", "pass-main");
  main.append(el("div", "pass-airline", airline), routeHeader(from, to));
  const meta = el("div", "pass-meta");
  meta.append(el("span", "when", when));
  if (price) meta.append(el("b", null, price));
  meta.append(el("span", "when", seats + " seats left"));
  main.appendChild(meta);

  const stub = el("div", "stub");
  const fid = el("div", "fid", "#" + flightId);
  fid.prepend(el("small", null, "Flight"));
  stub.append(fid, button);

  pass.append(main, stub);
  return pass;
}

function bookingRow(id, status, from, to, when, buttons) {
  const row = el("div", "row");
  row.append(el("strong", null, from + " to " + to), el("span", "sub", "Booking #" + id + " · " + when));
  const side = el("div", "side");
  side.appendChild(el("span", "status " + status, status));
  for (const button of buttons || []) side.appendChild(button);
  row.appendChild(side);
  return row;
}

function renderAssistant(text) {
  const bubble = el("div", "bubble");
  const changeHint = text.match(/Say "(rebook|reschedule) (\d+) on \d+"/);
  let route = { from: "", to: "" };
  let group = null;
  let groupType = null;
  let cardIndex = 0;

  function target(type, className) {
    if (groupType !== type) {
      group = el("div", className);
      bubble.appendChild(group);
      groupType = type;
    }
    return group;
  }

  for (const line of text.split("\n")) {
    let m;
    if ((m = line.match(ROUTE_HEAD))) {
      route = { from: m[1], to: m[2] };
      groupType = null;
    } else if ((m = line.match(FLIGHT_LINE))) {
      target("passes", "passes").appendChild(
        passCard(cardIndex++, m[1], route.from, route.to, m[2], m[3], m[4], m[5],
          actionButton("Book", "book " + m[5], "dark"))
      );
    } else if ((m = line.match(OPTION_LINE)) && changeHint) {
      target("passes", "passes").appendChild(
        passCard(cardIndex++, m[2], route.from, route.to, m[3], "", m[4], m[1],
          actionButton("Choose", changeHint[1] + " " + changeHint[2] + " on " + m[1], "dark"))
      );
    } else if ((m = line.match(BOOKING_LINE))) {
      const buttons = m[2] === "booked"
        ? [actionButton("Reschedule", "reschedule " + m[1]), actionButton("Cancel", "cancel " + m[1])]
        : [];
      target("rows", "rows").appendChild(bookingRow(m[1], m[2], m[3], m[4], m[5], buttons));
    } else if ((m = line.match(MISSED_LINE))) {
      const ok = m[5] === "can be rebooked";
      const buttons = ok ? [actionButton("Rebook", "rebook " + m[1], "primary")] : [];
      target("rows", "rows").appendChild(
        bookingRow(m[1], ok ? "ok" : "late", m[2], m[3], m[4], buttons)
      );
      // show the readable status text instead of "ok"/"late"
      const pill = group.lastChild.querySelector(".status");
      pill.textContent = m[5];
    } else if (line.trim()) {
      const p = el("p", /^Say "/.test(line) ? "hint" : "", line);
      bubble.appendChild(p);
      groupType = null;
    }
  }

  if (/^Done!/.test(text)) bubble.classList.add("done");

  if (text.includes('Reply "confirm"')) {
    const actions = el("div", "actions");
    actions.appendChild(actionButton("Confirm", "confirm", "primary", true));
    bubble.appendChild(actions);
  }
  return bubble;
}

function addMessage(role, text) {
  const wrap = el("div", "msg " + role);
  wrap.appendChild(role === "assistant" ? renderAssistant(text) : el("div", "bubble", text));
  log.appendChild(wrap);
  return wrap;
}

function addTyping() {
  const wrap = el("div", "msg assistant");
  const bubble = el("div", "bubble");
  const dots = el("span", "typing");
  dots.append(el("i"), el("i"), el("i"));
  bubble.appendChild(dots);
  wrap.appendChild(bubble);
  log.appendChild(wrap);
  return wrap;
}

// A "Confirm" button only makes sense on the newest assistant message.
function lockOldActions() {
  const messages = log.querySelectorAll(".msg.assistant");
  messages.forEach((message, index) => {
    if (index < messages.length - 1) {
      message.querySelectorAll("button[data-once]").forEach(b => { b.disabled = true; });
    }
  });
}

function showLoggedOut() {
  addMessage("assistant", "Please log in to use the assistant.");
  const wrap = el("div", "msg assistant");
  const link = el("a", "btn btn-primary", "Log in");
  link.href = "/login.html";
  wrap.appendChild(link);
  log.appendChild(wrap);
  input.disabled = true;
  sendButton.disabled = true;
  chipsBox.hidden = true;
}

let busy = false;

async function send(text) {
  text = text.trim();
  if (!text || busy) return;

  busy = true;
  errorBox.textContent = "";
  const userMessage = addMessage("user", text);
  input.value = "";
  const typing = addTyping();
  scrollToEnd();

  try {
    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text })
    });
    const data = await res.json();
    typing.remove();

    if (res.status === 401) {
      userMessage.remove();
      showLoggedOut();
    } else if (!res.ok) {
      userMessage.remove();
      errorBox.textContent = data.message || "Something went wrong. Try again.";
    } else {
      addMessage("assistant", data.reply);
    }
  } catch (error) {
    typing.remove();
    userMessage.remove();
    errorBox.textContent = "Can't reach the server. Check that it is running, then try again.";
  }

  busy = false;
  lockOldActions();
  scrollToEnd();
  if (!input.disabled) input.focus();
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  send(input.value);
});

for (const label of SUGGESTIONS) {
  const chip = el("button", "chip", label);
  chip.type = "button";
  chip.addEventListener("click", () => send(label));
  chipsBox.appendChild(chip);
}

async function loadHistory() {
  try {
    const res = await fetch("/chat");
    if (res.status === 401) {
      showLoggedOut();
      return;
    }
    const rows = await res.json();
    if (rows.length === 0) addMessage("assistant", WELCOME);
    for (const row of rows) addMessage(row.role, row.text);
    lockOldActions();
    scrollToEnd();
  } catch (error) {
    errorBox.textContent = "Can't reach the server. Check that it is running, then reload.";
  }
}

loadHistory();
