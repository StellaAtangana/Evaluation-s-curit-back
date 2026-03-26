const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./securenotes.db');

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'Admin',
        failed_attempts INTEGER DEFAULT 0,
        lock_until DATE DEFAULT NULL,
        bio TEXT DEFAULT NULL
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    )`);

    console.log("Base de données SQLite initialisée avec succès.");
});

module.exports = db;