const express = require("express");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("flights.db");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS flights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    airline TEXT NOT NULL,
    from_city TEXT NOT NULL,
    to_city TEXT NOT NULL,
    departs_at TEXT NOT NULL,
    arrives_at TEXT NOT NULL,
    price INTEGER NOT NULL,
    seats_left INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    flight_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'booked',
    paid INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (flight_id) REFERENCES flights(id)
  );
     CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  ); 
  CREATE TABLE IF NOT EXISTS rebooking_rules (
    id INTEGER PRIMARY KEY,
    fee_percent INTEGER NOT NULL,
    max_hours_after INTEGER NOT NULL
  );
    CREATE TABLE IF NOT EXISTS reschedule_rules (
    id INTEGER PRIMARY KEY,
    free_hours_before INTEGER NOT NULL,
    fee_percent INTEGER NOT NULL
  );
`);

const flightCount = db.prepare("SELECT COUNT(*) AS count FROM flights").get();

if (flightCount.count === 0) {
  const cities = ["Lagos", "Abuja", "Port Harcourt", "Kano", "Enugu"];
  const airlines = ["Harmattan Air", "Savannah Wings", "Atlantic Jet"];
  const hours = [7, 13, 18];

  const insertFlight = db.prepare(`
    INSERT INTO flights (airline, from_city, to_city, departs_at, arrives_at, price, seats_left)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (let day = 1; day <= 7; day++) {
    for (let a = 0; a < cities.length; a++) {
      for (let b = 0; b < cities.length; b++) {
        if (a === b) {
          continue;
        }

        const departs = new Date();
        departs.setUTCDate(departs.getUTCDate() + day);
        departs.setUTCHours(hours[(a * 2 + b + day) % 3], 0, 0, 0);
        const arrives = new Date(departs.getTime() + 90 * 60 * 1000);

        insertFlight.run(
          airlines[(a + b + day) % 3],
          cities[a],
          cities[b],
          departs.toISOString().slice(0, 16).replace("T", " "),
          arrives.toISOString().slice(0, 16).replace("T", " "),
          60000 + ((a * 7 + b * 3) % 5) * 12000,
          10 + ((day * 3 + a + b) % 20)
        );
      }
    }
  }
  console.log("Flights added to database");
}

if (!db.prepare("SELECT id FROM rebooking_rules").get()) {
  db.prepare("INSERT INTO rebooking_rules (id, fee_percent, max_hours_after) VALUES (1, 20, 72)").run();
}

if (!db.prepare("SELECT id FROM reschedule_rules").get()) {
  db.prepare("INSERT INTO reschedule_rules (id, free_hours_before, fee_percent) VALUES (1, 24, 10)").run();
}

console.log("Database ready");

const app = express();
app.use(express.static("public"));
app.use(express.json());

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return salt + ":" + hash;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const attempt = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(attempt, Buffer.from(hash, "hex"));
}

function getCurrentUser(req) {
  const cookieHeader = req.headers.cookie || "";
  const match = cookieHeader.split("; ").find(c => c.startsWith("session="));
  if (!match) return null;

  const token = match.slice("session=".length);
  const user = db
    .prepare(`
      SELECT users.id, users.name, users.email, users.role
      FROM sessions
      JOIN users ON users.id = sessions.user_id
      WHERE sessions.token = ?
    `)
    .get(token);

  return user || null;
}

function requireLogin(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) {
    return res.status(401).json({ message: "Please log in first" });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) {
    return res.status(401).json({ message: "Please log in first" });
  }
  if (user.role !== "admin") {
    return res.status(403).json({ message: "Admins only" });
  }
  req.user = user;
  next();
}

app.post("/register", (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password || password.length < 8) {
    return res.status(400).json({
      message: "Name, email and a password of at least 8 characters are required"
    });
  }

  const cleanEmail = email.trim().toLowerCase();

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
  if (existing) {
    return res.status(409).json({ message: "That email is already registered" });
  }

  const result = db
    .prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)")
    .run(name, cleanEmail, hashPassword(password));

  res.json({ message: "Account created", userId: Number(result.lastInsertRowid) });
});

app.post("/login", (req, res) => {
  const { email, password } = req.body;

  const user = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get((email || "").trim().toLowerCase());

  if (!user || !verifyPassword(password || "", user.password_hash)) {
    return res.status(401).json({ message: "Wrong email or password" });
  }

  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions (token, user_id) VALUES (?, ?)").run(token, user.id);

  res.setHeader(
    "Set-Cookie",
    `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`
  );
  res.json({ message: "Logged in", name: user.name });
});

app.get("/me", requireLogin, (req, res) => {
  res.json(req.user);
});

app.post("/logout", (req, res) => {
  const cookieHeader = req.headers.cookie || "";
  const match = cookieHeader.split("; ").find(c => c.startsWith("session="));

  if (match) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(match.slice("session=".length));
  }

  res.setHeader("Set-Cookie", "session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
  res.json({ message: "Logged out" });
});

app.get("/flights", (req, res) => {
  const { from, to, date } = req.query;

  const rows = db
    .prepare(`
      SELECT * FROM flights
      WHERE LOWER(from_city) = LOWER(?)
        AND LOWER(to_city) = LOWER(?)
        AND substr(departs_at, 1, 10) = ?
        AND seats_left > 0
      ORDER BY departs_at
    `)
    .all(from || "", to || "", date || "");

  res.json(rows);
});

app.post("/bookings", requireLogin, (req, res) => {
  const flightId = Number(req.body.flightId);

  const flight = db.prepare("SELECT * FROM flights WHERE id = ?").get(flightId);
  if (!flight) {
    return res.status(404).json({ message: "Flight not found" });
  }
  const nowUtc = new Date().toISOString().slice(0, 16).replace("T", " ");
    if (flight.departs_at <= nowUtc) {
    return res.status(400).json({ message: "That flight has already departed" });
  }
  if (flight.seats_left < 1) {
    return res.status(409).json({ message: "No seats left on this flight" });
  }

  db.exec("BEGIN");
  try {
    const result = db
      .prepare("INSERT INTO bookings (user_id, flight_id) VALUES (?, ?)")
      .run(req.user.id, flightId);
    db.prepare("UPDATE flights SET seats_left = seats_left - 1 WHERE id = ?").run(flightId);
    db.exec("COMMIT");
    res.json({ message: "Flight booked", bookingId: Number(result.lastInsertRowid) });
  } catch (error) {
    db.exec("ROLLBACK");
    res.status(500).json({ message: "Booking failed" });
  }
});

app.get("/my-bookings", requireLogin, (req, res) => {
  const rows = db
    .prepare(`
      SELECT bookings.id, bookings.status, bookings.paid, bookings.created_at,
             flights.airline, flights.from_city, flights.to_city,
             flights.departs_at, flights.price
      FROM bookings
      JOIN flights ON flights.id = bookings.flight_id
      WHERE bookings.user_id = ?
      ORDER BY flights.departs_at
    `)
    .all(req.user.id);

  res.json(rows);
});

app.get("/chat", requireLogin, (req, res) => {
  const rows = db
    .prepare("SELECT role, text, created_at FROM messages WHERE user_id = ? ORDER BY id")
    .all(req.user.id);

  res.json(rows);
});

function findCities(text) {
  const cities = db.prepare("SELECT DISTINCT from_city AS city FROM flights").all().map(r => r.city);
  const lower = text.toLowerCase();
  return cities
    .map(city => ({ city: city, pos: lower.indexOf(city.toLowerCase()) }))
    .filter(c => c.pos !== -1)
    .sort((a, b) => a.pos - b.pos)
    .map(c => c.city);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function makeDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

function findDate(text) {
  const lower = text.toLowerCase();
  const lagosNow = new Date(Date.now() + 60 * 60 * 1000);
  const today = lagosNow.toISOString().slice(0, 10);

  const iso = lower.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) return makeDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dmy = lower.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/);
  if (dmy) return makeDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));

  const named = lower.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(\d{4}))?\b/);
  if (named) {
    const month = MONTHS.indexOf(named[2]) + 1;
    const day = Number(named[1]);
    const year = named[3] ? Number(named[3]) : lagosNow.getUTCFullYear();
    let result = makeDate(year, month, day);
    if (result && !named[3] && result < today) result = makeDate(year + 1, month, day);
    return result;
  }

  if (lower.includes("tomorrow")) {
    return new Date(lagosNow.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }
  if (lower.includes("today")) return today;
  return null;
}

function lagosTime(utcText) {
  const d = new Date(utcText.replace(" ", "T") + ":00Z");
  return d.toLocaleString("en-GB", {
    timeZone: "Africa/Lagos", weekday: "short", day: "numeric",
    month: "short", hour: "2-digit", minute: "2-digit"
  });
}

function getRebookable(userId, bookingId) {
  const rule = db.prepare("SELECT * FROM rebooking_rules WHERE id = 1").get();
  const booking = db.prepare(`
    SELECT bookings.id, bookings.flight_id, flights.from_city, flights.to_city,
           flights.departs_at, flights.price,
           (julianday('now') - julianday(flights.departs_at)) * 24 AS hours_ago
    FROM bookings JOIN flights ON flights.id = bookings.flight_id
    WHERE bookings.id = ? AND bookings.user_id = ? AND bookings.status = 'booked'
      AND flights.departs_at < datetime('now')`).get(bookingId, userId);

  if (!booking) {
    return { error: "I can't find a departed booking #" + bookingId + " of yours." };
  }
  if (booking.hours_ago > rule.max_hours_after) {
    return { error: "Booking #" + bookingId + " left more than " + rule.max_hours_after + " hours ago, so it can no longer be rebooked." };
  }
  return { booking: booking, rule: rule };
}

function rebookBooking(userId, bookingId, newFlightId) {
  const found = getRebookable(userId, bookingId);
  if (found.error) return { ok: false, message: found.error };

  const target = db.prepare(`
    SELECT * FROM flights
    WHERE id = ? AND from_city = ? AND to_city = ?
      AND departs_at > datetime('now') AND seats_left > 0`)
    .get(newFlightId, found.booking.from_city, found.booking.to_city);

  if (!target) {
    return { ok: false, message: "Flight #" + newFlightId + " is no longer available. Say \"rebook " + bookingId + "\" to see the options again." };
  }

  try {
    db.exec("BEGIN");
    db.prepare("UPDATE bookings SET status = 'missed' WHERE id = ? AND user_id = ?").run(bookingId, userId);
    db.prepare("INSERT INTO bookings (user_id, flight_id) VALUES (?, ?)").run(userId, newFlightId);
    db.prepare("UPDATE flights SET seats_left = seats_left - 1 WHERE id = ?").run(newFlightId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false, message: "Rebooking failed. Nothing was changed." };
  }

  const fee = Math.round(found.booking.price * found.rule.fee_percent / 100);
  return { ok: true, target: target, fee: fee };
}

function getCancellable(userId, bookingId) {
  const booking = db.prepare(`
    SELECT bookings.id, bookings.flight_id, flights.from_city, flights.to_city, flights.departs_at
    FROM bookings JOIN flights ON flights.id = bookings.flight_id
    WHERE bookings.id = ? AND bookings.user_id = ? AND bookings.status = 'booked'
      AND flights.departs_at > datetime('now')`).get(bookingId, userId);

  if (!booking) {
    return { error: "I can't find an upcoming booking #" + bookingId + " of yours to cancel." };
  }
  return { booking: booking };
}

function cancelBooking(userId, bookingId) {
  const found = getCancellable(userId, bookingId);
  if (found.error) return { ok: false, message: found.error };

  try {
    db.exec("BEGIN");
    db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ? AND user_id = ?").run(bookingId, userId);
    db.prepare("UPDATE flights SET seats_left = seats_left + 1 WHERE id = ?").run(found.booking.flight_id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false, message: "Cancelling failed. Nothing was changed." };
  }
  return { ok: true, booking: found.booking };
}

function feeText(fee) {
  return fee === 0 ? "free" : "₦" + fee.toLocaleString("en-NG");
}

function getReschedulable(userId, bookingId) {
  const rule = db.prepare("SELECT * FROM reschedule_rules WHERE id = 1").get();
  const booking = db.prepare(`
    SELECT bookings.id, bookings.flight_id, flights.from_city, flights.to_city,
           flights.departs_at, flights.price,
           (julianday(flights.departs_at) - julianday('now')) * 24 AS hours_left
    FROM bookings JOIN flights ON flights.id = bookings.flight_id
    WHERE bookings.id = ? AND bookings.user_id = ? AND bookings.status = 'booked'
      AND flights.departs_at > datetime('now')`).get(bookingId, userId);

  if (!booking) {
    return { error: "I can't find an upcoming booking #" + bookingId + " of yours to reschedule." };
  }

  const fee = booking.hours_left < rule.free_hours_before
    ? Math.round(booking.price * rule.fee_percent / 100)
    : 0;
  return { booking: booking, rule: rule, fee: fee };
}

function rescheduleBooking(userId, bookingId, newFlightId) {
  const found = getReschedulable(userId, bookingId);
  if (found.error) return { ok: false, message: found.error };

  const target = db.prepare(`
    SELECT * FROM flights
    WHERE id = ? AND from_city = ? AND to_city = ? AND id != ?
      AND departs_at > datetime('now') AND seats_left > 0`)
    .get(newFlightId, found.booking.from_city, found.booking.to_city, found.booking.flight_id);

  if (!target) {
    return { ok: false, message: "Flight #" + newFlightId + " is no longer available. Say \"reschedule " + bookingId + "\" to see the options again." };
  }

  try {
    db.exec("BEGIN");
    db.prepare("UPDATE bookings SET status = 'rescheduled' WHERE id = ? AND user_id = ?").run(bookingId, userId);
    db.prepare("INSERT INTO bookings (user_id, flight_id) VALUES (?, ?)").run(userId, newFlightId);
    db.prepare("UPDATE flights SET seats_left = seats_left + 1 WHERE id = ?").run(found.booking.flight_id);
    db.prepare("UPDATE flights SET seats_left = seats_left - 1 WHERE id = ?").run(newFlightId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false, message: "Rescheduling failed. Nothing was changed." };
  }

  return { ok: true, target: target, fee: found.fee };
}

  function ensureFlights(daysAhead) {
  const cities = db.prepare("SELECT DISTINCT from_city AS city FROM flights ORDER BY city").all().map(r => r.city);
  if (cities.length < 2) return;

  const airlines = ["Harmattan Air", "Savannah Wings", "Atlantic Jet"];
  const hasDay = db.prepare("SELECT 1 FROM flights WHERE substr(departs_at, 1, 10) = ? LIMIT 1");
  const insert = db.prepare(`
    INSERT INTO flights (airline, from_city, to_city, departs_at, arrives_at, price, seats_left)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);

  let added = 0;
  for (let day = 0; day < daysAhead; day++) {
    const date = new Date(Date.now() + day * 86400000).toISOString().slice(0, 10);
    if (hasDay.get(date)) continue;

    cities.forEach((from, a) => {
      cities.forEach((to, b) => {
        if (a === b) return;
        const pick = (a + b + day) % 3;
        const hour = [7, 13, 18][pick];
        insert.run(
          airlines[pick], from, to,
          date + " " + String(hour).padStart(2, "0") + ":00",
          date + " " + String(hour + 1).padStart(2, "0") + ":30",
          72000 + pick * 12000,
          10 + ((day * 3 + a + b) % 20)
        );
        added++;
      });
    });
  }
  if (added > 0) console.log(added + " flights added");
}

ensureFlights(14);

  function ruleBasedReply(text, userId) {
  const lower = text.toLowerCase();

    const rescheduleMatch = lower.match(/\b(?:reschedule|change)\s+(?:booking\s*)?#?(\d+)(?:\s+on\s+(?:flight\s*)?#?(\d+))?/);
    if (rescheduleMatch) {
    const found = getReschedulable(userId, Number(rescheduleMatch[1]));
    if (found.error) return found.error;

    const booking = found.booking;
    const feeLine = "Change fee: " + feeText(found.fee) +
      (found.fee === 0 ? " (more than " + found.rule.free_hours_before + " hours before departure)."
                       : " (" + found.rule.fee_percent + "% of the fare, because the flight leaves within " + found.rule.free_hours_before + " hours).");

    if (!rescheduleMatch[2]) {
      const options = db.prepare(`
        SELECT * FROM flights
        WHERE from_city = ? AND to_city = ? AND id != ?
          AND departs_at > datetime('now') AND seats_left > 0
        ORDER BY departs_at LIMIT 4`).all(booking.from_city, booking.to_city, booking.flight_id);

      if (options.length === 0) return "There are no other flights from " + booking.from_city + " to " + booking.to_city + " right now.";

      const lines = options.map(f =>
        "Flight #" + f.id + ": " + f.airline + ", departs " + lagosTime(f.departs_at) + ", " + f.seats_left + " seats left");
      return "Other flights from " + booking.from_city + " to " + booking.to_city + ":\n" + lines.join("\n") +
        "\n" + feeLine + "\n" +
        "Say \"reschedule " + booking.id + " on " + options[0].id + "\" to choose one.";
    }

    const target = db.prepare(`
      SELECT * FROM flights
      WHERE id = ? AND from_city = ? AND to_city = ? AND id != ?
        AND departs_at > datetime('now') AND seats_left > 0`)
      .get(Number(rescheduleMatch[2]), booking.from_city, booking.to_city, booking.flight_id);

    if (!target) return "Flight #" + rescheduleMatch[2] + " is not available on your route.";

    return "You are about to reschedule booking #" + booking.id + " onto flight #" + target.id + ": " +
      target.airline + ", " + target.from_city + " to " + target.to_city + ", departs " +
      lagosTime(target.departs_at) + ". Fee: " + feeText(found.fee) + ". Reply \"confirm\" to proceed.";
  }
  
    const cancelMatch = lower.match(/\bcancel\s+(?:booking\s*)?#?(\d+)/);
    if (cancelMatch) {
    const found = getCancellable(userId, Number(cancelMatch[1]));
    if (found.error) return found.error;

    const b = found.booking;
    return "You are about to cancel booking #" + b.id + ": " + b.from_city + " to " + b.to_city +
      ", departs " + lagosTime(b.departs_at) + ". Reply \"confirm\" to cancel it.";
  }

    const rebookMatch = lower.match(/\brebook\s+#?(\d+)(?:\s+on\s+(?:flight\s*)?#?(\d+))?/);
    if (rebookMatch) {
    const found = getRebookable(userId, Number(rebookMatch[1]));
    if (found.error) return found.error;

    const booking = found.booking;
    const fee = Math.round(booking.price * found.rule.fee_percent / 100);
    const feeText = "₦" + fee.toLocaleString("en-NG");

    if (!rebookMatch[2]) {
      const options = db.prepare(`
        SELECT * FROM flights
        WHERE from_city = ? AND to_city = ? AND departs_at > datetime('now') AND seats_left > 0
        ORDER BY departs_at LIMIT 3`).all(booking.from_city, booking.to_city);

      if (options.length === 0) return "There are no later flights from " + booking.from_city + " to " + booking.to_city + " right now.";

      const lines = options.map(f =>
        "Flight #" + f.id + ": " + f.airline + ", departs " + lagosTime(f.departs_at) + ", " + f.seats_left + " seats left");
      return "Next flights from " + booking.from_city + " to " + booking.to_city + ":\n" + lines.join("\n") +
        "\nRebooking fee: " + feeText + " (" + found.rule.fee_percent + "% of your original fare).\n" +
        "Say \"rebook " + booking.id + " on " + options[0].id + "\" to choose one.";
    }

    const target = db.prepare(`
      SELECT * FROM flights
      WHERE id = ? AND from_city = ? AND to_city = ? AND departs_at > datetime('now') AND seats_left > 0`)
      .get(Number(rebookMatch[2]), booking.from_city, booking.to_city);

    if (!target) return "Flight #" + rebookMatch[2] + " is not available on your route.";

    return "You are about to rebook booking #" + booking.id + " onto flight #" + target.id + ": " +
      target.airline + ", " + target.from_city + " to " + target.to_city + ", departs " +
      lagosTime(target.departs_at) + ". Fee: " + feeText + ". Reply \"confirm\" to proceed.";
  }

    if (lower.includes("missed")) {
    const rule = db.prepare("SELECT * FROM rebooking_rules WHERE id = 1").get();
    const rows = db.prepare(`
      SELECT bookings.id, flights.from_city, flights.to_city, flights.departs_at,
             (julianday('now') - julianday(flights.departs_at)) * 24 AS hours_ago
      FROM bookings JOIN flights ON flights.id = bookings.flight_id
      WHERE bookings.user_id = ? AND bookings.status = 'booked'
        AND flights.departs_at < datetime('now')
      ORDER BY flights.departs_at DESC`).all(userId);

    if (rows.length === 0) return "I can't find a booking of yours that has already departed.";

    const lines = rows.map(b => {
      const ok = b.hours_ago <= rule.max_hours_after;
      return "#" + b.id + ": " + b.from_city + " to " + b.to_city + ", " + lagosTime(b.departs_at) +
        (ok ? " - can be rebooked" : " - too late to rebook");
    });
    return "These bookings have already departed:\n" + lines.join("\n") +
      "\nRule: rebooking is allowed within " + rule.max_hours_after + " hours, for a " + rule.fee_percent + "% fee.";
  }

    const bookMatch = lower.match(/\bbook\s+(?:flight\s*)?#?(\d+)/);
    if (bookMatch) {
    const flight = db.prepare("SELECT * FROM flights WHERE id = ?").get(Number(bookMatch[1]));
    if (!flight) return "I could not find flight #" + bookMatch[1] + ".";
    return "You are about to book flight #" + flight.id + ": " + flight.airline + ", " +
      flight.from_city + " to " + flight.to_city + ", departs " + lagosTime(flight.departs_at) +
      ", ₦" + flight.price.toLocaleString("en-NG") + ". Reply \"confirm\" to book it.";
  }

    if (lower.trim() === "confirm") {
    const last = db
      .prepare("SELECT text FROM messages WHERE user_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT 1")
      .get(userId);
    
    const pendingCancel = last && last.text.match(/about to cancel booking #(\d+)/);
    if (pendingCancel) {
      const result = cancelBooking(userId, Number(pendingCancel[1]));
      if (!result.ok) return result.message;
      return "Done! Booking #" + pendingCancel[1] + " is cancelled and the seat has been released. " +
        "(This is a practice project, so no money moves.)";
    }
       
    const pendingReschedule = last && last.text.match(/about to reschedule booking #(\d+) onto flight #(\d+)/);
    if (pendingReschedule) {
      const result = rescheduleBooking(userId, Number(pendingReschedule[1]), Number(pendingReschedule[2]));
      if (!result.ok) return result.message;
      return "Done! Booking #" + pendingReschedule[1] + " is rescheduled, and you are now booked on flight #" +
        result.target.id + " (" + result.target.from_city + " to " + result.target.to_city + ", " +
        lagosTime(result.target.departs_at) + "). Change fee: " + feeText(result.fee) +
        ". (This is a practice project, so no money is taken.)";
    }

    const pendingRebook = last && last.text.match(/about to rebook booking #(\d+) onto flight #(\d+)/);
    if (pendingRebook) {
      const result = rebookBooking(userId, Number(pendingRebook[1]), Number(pendingRebook[2]));
      if (!result.ok) return result.message;
      return "Done! Booking #" + pendingRebook[1] + " is marked as missed, and you are now booked on flight #" +
        result.target.id + " (" + result.target.from_city + " to " + result.target.to_city + ", " +
        lagosTime(result.target.departs_at) + "). Rebooking fee: ₦" + result.fee.toLocaleString("en-NG") +
        ". (This is a practice project, so no money is taken.)";
    }

    const pending = last && last.text.match(/about to book flight #(\d+)/);
    if (!pending) return "There is nothing to confirm. Say, for example, \"book 81\".";

    const result = bookFlight(userId, Number(pending[1]));
    if (!result.ok) return result.message;
    return "Done! Booked flight #" + result.flight.id + ", " + result.flight.from_city + " to " +
      result.flight.to_city + ". Say \"my bookings\" to see your trips.";
  }

    if (lower.includes("my bookings") || lower.includes("my trips")) {
    const rows = db.prepare(`
      SELECT bookings.id, bookings.status, flights.from_city, flights.to_city, flights.departs_at
      FROM bookings JOIN flights ON flights.id = bookings.flight_id
      WHERE bookings.user_id = ? ORDER BY flights.departs_at`).all(userId);
    if (rows.length === 0) return "You have no bookings yet.";
    return "Your bookings:\n" + rows.map(b =>
      "#" + b.id + " [" + b.status + "]: " + b.from_city + " to " + b.to_city + ", " + lagosTime(b.departs_at)).join("\n");
  }
  const cities = findCities(text);

    if (cities.length >= 2) {
    const from = cities[0];
    const to = cities[1];
    const date = findDate(text);

        if (!date && /\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}/.test(lower)) {
      return "I didn't understand that date. Try 17/12/2026, 17 Dec or tomorrow.";
    }

    const rows = date
      ? db.prepare(`SELECT * FROM flights WHERE from_city = ? AND to_city = ?
                    AND substr(departs_at, 1, 10) = ? AND seats_left > 0
                    ORDER BY departs_at LIMIT 3`).all(from, to, date)
      : db.prepare(`SELECT * FROM flights WHERE from_city = ? AND to_city = ?
                    AND departs_at >= datetime('now') AND seats_left > 0
                    ORDER BY departs_at LIMIT 3`).all(from, to);

    if (rows.length === 0) {
      return "I found no flights from " + from + " to " + to + (date ? " on " + date : "") + ". Try another date.";
    }
    const lines = rows.map(f =>
      f.airline + ", departs " + lagosTime(f.departs_at) + ", ₦" +
      f.price.toLocaleString("en-NG") + ", " + f.seats_left + " seats left (flight #" + f.id + ")"
    );
    return "Flights from " + from + " to " + to + " (Lagos time):\n" + lines.join("\n") + "\nSay \"book " + rows[0].id + "\" to book the first one.";
  }

  if (cities.length === 1) {
    return "I see " + cities[0] + ". Where are you flying from and to? For example: Lagos to Abuja tomorrow.";
  }
  if (/^(hi|hello|hey)\b/.test(lower)) {
    return "Hello! Tell me a route, for example: Lagos to Abuja tomorrow.";
  }
  return "I can search flights. Try: Lagos to Abuja, or Kano to Enugu 2026-12-14.";
}

function bookFlight(userId, flightId) {
  const flight = db.prepare("SELECT * FROM flights WHERE id = ?").get(flightId);
  if (!flight) return { ok: false, message: "I could not find flight #" + flightId + "." };
  const nowUtc = new Date().toISOString().slice(0, 16).replace("T", " ");
  if (flight.departs_at <= nowUtc) return { ok: false, message: "Flight #" + flightId + " has already departed." };
  if (flight.seats_left < 1) return { ok: false, message: "Flight #" + flightId + " is full." };

  try {
    db.exec("BEGIN");
    db.prepare("INSERT INTO bookings (user_id, flight_id) VALUES (?, ?)").run(userId, flightId);
    db.prepare("UPDATE flights SET seats_left = seats_left - 1 WHERE id = ?").run(flightId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    return { ok: false, message: "Booking failed. Please try again." };
  }
  return { ok: true, flight: flight };
}

app.post("/chat", requireLogin, (req, res) => {
  const text = (req.body.text || "").trim();

  if (!text) {
    return res.status(400).json({ message: "Please type a message" });
  }
  if (text.length > 500) {
    return res.status(400).json({ message: "Message is too long (500 characters max)" });
  }

  const insert = db.prepare("INSERT INTO messages (user_id, role, text) VALUES (?, ?, ?)");
  insert.run(req.user.id, "user", text);

    const reply = ruleBasedReply(text, req.user.id);
  insert.run(req.user.id, "assistant", reply);

  res.json({ reply: reply });
});

app.listen(3001, function () {
  console.log("Flight server running on http://localhost:3001");
});