const helmet = require('helmet');
module.exports = helmet({
    contentSecurityPolicy: {
        directives: {
            "script-src": ["'self'", "example.com"],
        },
    },
});