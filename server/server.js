const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
app.use(express.json());
app.use(cors());

const dbPath = path.resolve(__dirname, 'ticketflow.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Database configuration crash:', err.message);
  } else {
    console.log('Database connected successfully to SQLite Local File.');
  }
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      email TEXT UNIQUE,
      password TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id TEXT UNIQUE,
      customer_name TEXT,
      customer_email TEXT,
      subject TEXT,
      description TEXT,
      status TEXT DEFAULT 'Open',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id TEXT,
      note_text TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ticket_id) REFERENCES tickets(ticket_id)
    )
  `);
});

app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body;
  const stmt = db.prepare("INSERT INTO users (name, email, password) VALUES (?, ?, ?)");
  stmt.run(name, email, password, function(err) {
    if (err) {
      if (err.message.includes('UNIQUE constraint failed')) {
        return res.status(400).json({ message: "Operator email already registered." });
      }
      return res.status(500).json({ message: err.message });
    }
    res.status(201).json({ message: "Operator profile deployed successfully!" });
  });
  stmt.finalize();
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  db.get("SELECT * FROM users WHERE email = ? AND password = ?", [email, password], (err, row) => {
    if (err) return res.status(500).json({ message: err.message });
    if (!row) return res.status(400).json({ message: "Invalid entry credentials." });
    res.json({ token: "mock_jwt_token_for_mvp", message: "Authentication successful!" });
  });
});

app.post('/api/tickets', (req, res) => {
  const { customer_name, customer_email, subject, description } = req.body;
  db.get("SELECT COUNT(*) AS count FROM tickets", (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    const nextNum = row.count + 1;
    const ticket_id = `TKT-${String(nextNum).padStart(3, '0')}`;
    
    const stmt = db.prepare(`
      INSERT INTO tickets (ticket_id, customer_name, customer_email, subject, description)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(ticket_id, customer_name, customer_email, subject, description, function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.status(201).json({ ticket_id });
    });
    stmt.finalize();
  });
});

app.get('/api/tickets', (req, res) => {
  const { status, search } = req.query;
  let query = "SELECT ticket_id, customer_name, subject, status, created_at FROM tickets WHERE 1=1";
  let params = [];

  if (status) {
    query += " AND status = ?";
    params.push(status);
  }
  if (search) {
    query += " AND (customer_name LIKE ? OR ticket_id LIKE ? OR subject LIKE ?)";
    const searchParam = `%${search}%`;
    params.push(searchParam, searchParam, searchParam);
  }

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.get('/api/tickets/:ticket_id', (req, res) => {
  const { ticket_id } = req.params;
  db.get("SELECT * FROM tickets WHERE ticket_id = ?", [ticket_id], (err, ticket) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    db.all("SELECT note_text, created_at FROM notes WHERE ticket_id = ?", [ticket_id], (err, notes) => {
      if (err) return res.status(500).json({ error: err.message });
      ticket.notes = notes;
      res.json(ticket);
    });
  });
});

app.put('/api/tickets/:ticket_id', (req, res) => {
  const { ticket_id } = req.params;
  const { status, notes } = req.body;
  db.run("UPDATE tickets SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE ticket_id = ?", [status, ticket_id], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    if (notes) {
      const stmt = db.prepare("INSERT INTO notes (ticket_id, note_text) VALUES (?, ?)");
      stmt.run(ticket_id, notes, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true });
      });
      stmt.finalize();
    } else {
      res.json({ success: true });
    }
  });
});

// ABSOLUTE FORCE ENDPOINT: Deletes logs instantly without relational blocks checking
app.delete('/api/tickets/:ticket_id', (req, res) => {
  const { ticket_id } = req.params;
  db.run("DELETE FROM notes WHERE ticket_id = ?", [ticket_id], () => {
    db.run("DELETE FROM tickets WHERE ticket_id = ?", [ticket_id], () => {
      res.json({ success: true, message: "Flushed completely." });
    });
  });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server listening at endpoint entry port: ${PORT}`));