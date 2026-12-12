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

  const reply = "You said: " + text + ". I can't search flights from the chat just yet.";
  insert.run(req.user.id, "assistant", reply);

  res.json({ reply: reply });
});

app.listen(3001, function () {
  console.log("Flight server running on http://localhost:3001");
});