# SkyHelper: flight chat assistant (practice project)
![The chat during a rebooking](Screenshot.png)

A chat-based flight assistant built to learn full-stack development. A traveller can log in, search flights by typing a route, book with a confirmation step, and rebook after a missed flight, all from one chat window.

> **This is a prototype.** All flights, airlines and prices are generated sample data. No real bookings are made and no money is taken.

## What it does

- **Accounts and login.** Register, log in and log out. Passwords are stored as salted hashes (scrypt), never in plain text. Sessions use an HttpOnly cookie.
- **Flight search by chat.** Type `Lagos to Abuja`, `Kano to Enugu 2026-12-20` or `Lagos to Port Harcourt tomorrow`.
- **Booking with confirmation.** `book 81` shows the flight and waits. Nothing changes until you reply `confirm`.
- **Missed-flight rebooking.** `I missed my flight` lists your departed bookings and whether the airline rule still allows a rebooking. `rebook 
- **Cancel a booking.** `cancel 7` shows the booking and waits for `confirm`. Only your own upcoming bookings can be cancelled, and the seat is released.
5` shows the next flights and the fee, then `confirm` marks the old booking as missed and creates a new one.
- **My bookings.** `my bookings` lists your trips and their status.
- **Saved conversation.** Chat history is stored per user and reloads on refresh.

## How it works

| Part | Technology |
|---|---|
| Server | Node.js and Express |
| Database | SQLite (Node's built-in `node:sqlite`) |
| Front end | Plain HTML, CSS and JavaScript |
| Assistant | Rule-based: it reads cities, dates and commands from the message and calls the same database queries as the rest of the app |

Design choices worth noting:

- **Changes happen only after `confirm`.** The pending action is read from the saved conversation, so nobody can confirm something they never asked for.
- **Booking and rebooking use database transactions.** The booking row and the seat count change together, or not at all.
- **A traveller only ever sees their own data.** The user id comes from the session on the server, never from the browser.
- **Policy lives in a table.** The rebooking window (72 hours) and fee (20%) are stored in `rebooking_rules`, so the assistant reads the rule instead of inventing one.
- **Times are stored in UTC** and shown in Lagos time.
- **Flights refresh on start.** The server tops up the next 14 days of sample flights each time it starts.

## Run it locally

You need Node.js 22.5 or newer (it uses the built-in SQLite module).

```bash
git clone https://github.com/hayo-star/Flight-chat.git
cd Flight-chat
npm install
node server.js
```

Then open `http://localhost:3001/login.html`, create an account, and open the assistant from the home page.

The database file (`flights.db`) is created automatically on the first run and is not stored in the repository.

## Try it

```
hello
lagos to abuja
book 81
confirm
my bookings
I missed my flight
rebook 5
```

## Limits

- The assistant understands a fixed set of commands. It is not a language model.
- No real flight data, payments or refunds. The rebooking fee is shown but not charged.
- It reads the first city in a message as the origin, so "to Abuja from Lagos" is read the wrong way round.
- No password reset or email confirmation yet.

## Ideas for next steps

- Replace the rule-based reply with a language model, keeping the same database tools underneath.
- Cancel a booking, and show a booking summary.
- Connect a flight-data provider's test (sandbox) environment instead of sample data.
