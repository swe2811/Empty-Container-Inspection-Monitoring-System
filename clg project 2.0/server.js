/**
 * Empty Container Inspection Web Application
 * Main Server Entry Point
 * 
 * This server provides APIs for container inspection management,
 * including user authentication, inspection CRUD, damage reporting,
 * photo upload, and report generation.
 */

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');

// Import database module
const { initializeDatabase, closeDatabase } = require('./database/db');

// Import routes
const authRoutes = require('./routes/auth');
const inspectionsRoutes = require('./routes/inspections');
const damagesRoutes = require('./routes/damages');
const photosRoutes = require('./routes/photos');
const reportsRoutes = require('./routes/reports');
const jobsRoutes = require('./routes/jobs');

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 3000;

// =============================================================================
// MIDDLEWARE CONFIGURATION
// =============================================================================

// Enable CORS for all origins (configure for production)
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// Parse JSON bodies
app.use(bodyParser.json({ limit: '50mb' }));

// Parse URL-encoded bodies
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Serve uploaded photos
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Request logging middleware
app.use((req, res, next) => {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${req.method} ${req.url}`);
    next();
});

// =============================================================================
// API ROUTES
// =============================================================================

// Authentication routes
app.use('/api/auth', authRoutes);

// Inspection routes
app.use('/api/inspections', inspectionsRoutes);

// Damage routes
app.use('/api/damages', damagesRoutes);

// Photo routes
app.use('/api/photos', photosRoutes);

// Report routes
app.use('/api/reports', reportsRoutes);

// Jobs routes
app.use('/api/jobs', jobsRoutes);

// Reference data routes (from inspections)
app.get('/api/reference/container-types', (req, res) => {
    const { queryAll } = require('./database/db');
    try {
        const types = queryAll('SELECT * FROM container_types ORDER BY code');
        res.json({ success: true, containerTypes: types });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/reference/shipping-lines', (req, res) => {
    const { queryAll } = require('./database/db');
    try {
        const lines = queryAll('SELECT * FROM shipping_lines WHERE is_active = 1 ORDER BY name');
        res.json({ success: true, shippingLines: lines });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/reference/yards', (req, res) => {
    const { queryAll } = require('./database/db');
    try {
        const yards = queryAll('SELECT * FROM yards WHERE is_active = 1 ORDER BY name');
        res.json({ success: true, yards: yards });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/reference/damage-locations', (req, res) => {
    const { queryAll } = require('./database/db');
    try {
        const locations = queryAll('SELECT * FROM damage_locations ORDER BY name');
        res.json({ success: true, damageLocations: locations });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/reference/damage-types', (req, res) => {
    const { queryAll } = require('./database/db');
    try {
        const types = queryAll('SELECT * FROM damage_types ORDER BY name');
        res.json({ success: true, damageTypes: types });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// =============================================================================
// PAGE ROUTES
// =============================================================================

// Serve main pages
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/inspection', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'inspection.html'));
});

app.get('/reports', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'reports.html'));
});

app.get('/users', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'users.html'));
});

app.get('/tracking', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'tracking.html'));
});

app.get('/jobs', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'jobs.html'));
});

// =============================================================================
// ERROR HANDLING
// =============================================================================

// 404 handler
app.use((req, res, next) => {
    res.status(404).json({
        success: false,
        message: 'Endpoint not found'
    });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Server Error:', err);

    // Handle multer errors
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
            success: false,
            message: 'File too large. Maximum size is 10MB.'
        });
    }

    res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
});

// =============================================================================
// SERVER STARTUP
// =============================================================================

// Initialize database before starting server
try {
    initializeDatabase();
    console.log('✅ Database initialized successfully');
} catch (error) {
    console.error('❌ Failed to initialize database:', error.message);
    process.exit(1);
}

// Ensure upload directory exists
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
    console.log('✅ Upload directory created');
}

// Start the server
const server = app.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════════════════════════╗
║     Empty Container Inspection System                      ║
║     Server running on http://localhost:${PORT}             ║
╠════════════════════════════════════════════════════════════╣
║  Endpoints:                                                ║
║  - Login:      http://localhost:${PORT}/                   ║
║  - Dashboard:  http://localhost:${PORT}/dashboard          ║
║  - Inspection: http://localhost:${PORT}/inspection         ║
║  - Reports:    http://localhost:${PORT}/reports            ║
║  - Users:      http://localhost:${PORT}/users              ║
╚════════════════════════════════════════════════════════════╝
    `);
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\n🛑 Shutting down server...');
    closeDatabase();
    server.close(() => {
        console.log('Server closed');
        process.exit(0);
    });
});

process.on('SIGTERM', () => {
    console.log('\n🛑 Shutting down server...');
    closeDatabase();
    server.close(() => {
        console.log('Server closed');
        process.exit(0);
    });
});

module.exports = app;
