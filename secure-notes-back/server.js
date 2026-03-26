require('dotenv').config();
const fs = require('fs');
const { body, validationResult } = require('express-validator'); 
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const sanitizeHtml = require('sanitize-html');
const rateLimit = require('express-rate-limit'); 
const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 3, 
    message: 'Trop de tentatives de création de compte depuis cette IP, réessayez plus tard.'
});
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Limites de tentatives atteintes.'
});

const adminDeleteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 3,
    message: 'Trop de suppressions en peu de temps...'
});

const helmetSecurity = require('./helmet');
const db = require('./database');
const verifyToken = require('./middleware/auth');
const isAdmin = require('./middleware/isAdmin');
const { count } = require('console');

if (!process.env.JWT_SECRET) {
    console.error("FATAL : JWT_SECRET manquant dans .env");
    process.exit(1);
}

function logSecurityEvent(message) {
    const timestamp = new Date().toISOString();
    const logLine = `[${timestamp}] - ${message}\n`;
    fs.appendFile('security.log', logLine, (err) => {
        if (err) console.error("Erreur log sécurité :", err);
    });
}

const app = express();
app.disable('x-powered-by');

app.use(cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json({ limit: '10kb' }));
app.use(helmetSecurity);

const isValidEmail = (email) => email.includes("@") && email.includes(".");
const isValidPassword = (password) => password.length >= 3;

app.post('/api/auth/login', loginLimiter, (req, res) => {
    const { email, password } = req.body;

    if (!email || !password)
        return res.status(400).json({ error: "Email et mot de passe requis" });

    if (!isValidEmail(email))
        return res.status(400).json({ error: "Format email invalide" });

    db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
        if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
        if (!user) return res.status(401).json({ error: "Identifiants incorrects" });

        if (user.lock_until && Date.now() < user.lock_until) {
            const minutesLeft = Math.ceil((user.lock_until - Date.now()) / 60000);
            logSecurityEvent(`Compte bloqué pour ${email}`);
            return res.status(403).json({ 
                error: `Compte temporairement bloqué. Réessayez dans ${minutesLeft} minute(s).` 
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            const attempts = user.failed_attempts + 1;
            const lockUntil = attempts >= 5
                ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
                : null;

            db.run(
                `UPDATE users SET failed_attempts = ?, lock_until = ? WHERE id = ?`,
                [attempts, lockUntil, user.id]
            );

            logSecurityEvent(`Tentative échouée pour ${email} (tentative ${attempts})`);
            return res.status(401).json({ error: "Identifiants incorrects" });
        }

        db.run(
            `UPDATE users SET failed_attempts = 0, lock_until = NULL WHERE id = ?`,
            [user.id]
        );

        const token = jwt.sign(
            { userId: user.id, email: user.email, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '24h' }
        );

        logSecurityEvent(`Connexion réussie pour ${email}`);
        res.json({
            message: "Connexion réussie",
            user: { id: user.id, email: user.email, role: user.role },
            token
        });
    });
});

app.post('/api/auth/inscription', registerLimiter, body('email').isEmail().withMessage('Format d\'email invalide'), body('password').isLength({ min: 3 }).withMessage('Le mot de passe doit faire au moins 3 caractères'), async (req, res) => {
    const { email, password } = req.body;
    const errors = validationResult(req);
    if (!errors.isEmpty())
        return res.status(400).json({ errors: errors.array() });
    if (!email || !password)
        return res.status(400).json({ error: "Email et mot de passe requis" });

    if (!isValidEmail(email))
        return res.status(400).json({ error: "Format email invalide" });

    if (!isValidPassword(password))
        return res.status(400).json({ error: "Mot de passe trop court (3 caractères min)" });

    db.get(`SELECT id FROM users WHERE email = ?`, [email], async (err, existing) => {
        if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        }  
        if (existing) return res.status(409).json({ error: "Email déjà utilisé" });

        const hashed = await bcrypt.hash(password, 12);
        db.run(
            `INSERT INTO users (email, password) VALUES (?, ?)`,
            [email, hashed],
            function (err) {
                if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } ; 
                logSecurityEvent(`Nouvel utilisateur inscrit : ${email}`);
                res.status(201).json({ message: "Inscription réussie", userId: this.lastID });
            }
        );
    });
});

app.post("/api/notes", verifyToken, (req, res) => {
    const { content } = req.body;
    const userId = req.user.userId;

    if (!content)
        return res.status(400).json({ error: "Contenu obligatoire" });

    const clean = sanitizeHtml(content, { allowedTags: [], allowedAttributes: {} });

    if (!clean.trim())
        return res.status(400).json({ error: "Contenu invalide" });

    db.run(
        "INSERT INTO notes (content, user_id) VALUES (?, ?)",
        [clean, userId],
        function (err) {
            if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
            res.status(201).json({
                message: "Note ajoutée",
                note: { id: this.lastID, content: clean, user_id: userId }
            });
        }
    );
});

app.get("/api/notes", verifyToken, (req, res) => {
    db.all(
        "SELECT * FROM notes WHERE user_id = ? ORDER BY id DESC",
        [req.user.userId],
        (err, rows) => {
            if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        }  
        }
    );
});

app.delete("/api/notes/:id", verifyToken, (req, res) => {
    const noteId = Number(req.params.id);

    if (!Number.isInteger(noteId))
        return res.status(400).json({ error: "ID invalide" });

    db.run(
        "DELETE FROM notes WHERE id = ? AND user_id = ?",
        [noteId, req.user.userId],
        function (err) {
            if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
            if (this.changes === 0)
                return res.status(404).json({ error: "Note non trouvée" });
            res.json({ message: "Note supprimée" });
        }
    );
});

app.delete("/api/users/me", verifyToken, (req, res) => { 
    const userId = req.user.userId;
    db.run(
        "DELETE FROM notes WHERE user_id = ?",
        [userId],
        function (err) {
            if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 

            db.run(
                "DELETE FROM users WHERE id = ?",
                [userId],
                function (err) {
                if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
                    if (this.changes === 0)
                        return res.status(404).json({ error: "Utilisateur non trouvé" });
                    res.json({ message: "Compte supprimé" });
                }
            );
        }
    );
});

app.put("/api/users/:id", verifyToken, body('email').isEmail().withMessage('Format d\'email invalide'), async (req, res) => { 
    const { email, bio } = req.body;
    const targetId = Number(req.params.id);
    if (req.user.userId !== targetId)
        return res.status(403).json({ error: "Impossible de modifier le profil d'un autre utilisateur" });
    const errors = validationResult(req);
    if (!errors.isEmpty())
        return res.status(400).json({ errors: errors.array() });
    const cleanBio = bio ? sanitizeHtml(bio, { allowedTags: [], allowedAttributes: {} }) : null;

    db.run(
        "UPDATE users SET email = ?, bio = ? WHERE id = ?",
        [email, cleanBio, targetId],
        function (err) {
        if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
            if (this.changes === 0)
                return res.status(404).json({ error: "Utilisateur non trouvé" });
            res.json({ message: "Profil mis à jour" });
        }
    );
});//Mission 1 création de la route Back-end  PUT

app.get("/api/admin/users ",verifyToken,isAdmin,(req,res) =>{
    const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
    const origin = req.headers.origin || req.headers.referer || '';
    if (!origin.startsWith(allowedOrigin))
        return res.status(403).json({ error: "Accès refusé" });
        db.all("SELECT id,email,role,bio FROM users",[],(err,rows)=>{
            if(err){
                console.error(err.message)
                return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
            }
            res.json(row);
        } );
});//Mission 2Création de la route GET


app.delete("/api/admin/users/:id",verifyToken,isAdmin,adminDeleteLimiter,(req,res)=>{
    const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
    const origin = req.headers.origin || req.headers.referer || '';
    if (!origin.startsWith(allowedOrigin))
        return res.status(403).json({ error: "Accès refusé" });
    db.run(
        "DELETE FROM notes WHERE user_id = ?",
        [targetId],
        function (err) {
            if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
            db.run(
                "DELETE FROM users WHERE id = ?",
                [targetId],
                function (err) {
                if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        } 
                    if (this.changes === 0)
                        return res.status(404).json({ error: "Utilisateur non trouvé" });
                    res.json({ message: "Compte supprimé" });
                }
            );
        }
    );
});//Mission 3 creationde la route deleteAdmin

app.get("/api/admin/logs",verifyToken,isAdmin,(req,res)=>{
    const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
    const origin = req.headers.origin || req.headers.referer || '';
    if (!origin.startsWith(allowedOrigin))
        return res.status(403).json({ error: "Accès refusé" });
    fs.readFile('admin_actions.log', 'utf8', (err, data) => {
    if (err) {
        console.error(err.message);
        return;
    }
    console.log('File content:', data);
});
    const lines = data.split("\n").filter(line => line.trim() !== "");
    return res.json({
        count:lines.length,
        logs:lines
    });

});//Mission5 creation route get_admins_log 





app.get('/api/users', verifyToken, isAdmin, (req, res) => {
    
    db.all("SELECT id, email, role FROM users", [], (err, rows) => {
        if (err){
            console.error(err.message)
            return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
        }  
        res.json(rows);
    });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
    console.log(`Serveur démarré sur http://localhost:${PORT}`)
);