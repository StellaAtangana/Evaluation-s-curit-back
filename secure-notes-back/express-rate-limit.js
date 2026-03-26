const { rateLimit } = require('express-rate-limit');

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 5, // Limite chaque IP à 100 requêtes par fenêtre
    statusCode: 429,
    standardHeaders: 'draft-8', 
    legacyHeaders: false,
    message: { 
        error: "Trop de requêtes provenant de cette adresse IP, veuillez réessayer après 15 minutes." 
    },
    skip: (req) => true,
});

module.exports = limiter;