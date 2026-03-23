/**
 * Database Connection Module
 * Handles SQLite database initialization and provides query utilities
 */

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

// Database file path
const DB_PATH = path.join(__dirname, 'container_inspection.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

let db = null;

/**
 * Initialize the database connection and run schema
 * @returns {Database} SQLite database instance
 */
function initializeDatabase() {
    try {
        // Create database connection
        db = new Database(DB_PATH);

        // Enable foreign keys
        db.pragma('foreign_keys = ON');

        // Read and execute schema
        if (fs.existsSync(SCHEMA_PATH)) {
            const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
            db.exec(schema);
            console.log('✅ Database schema initialized successfully');
        }

        // Run migrations for existing databases
        runMigrations();

        return db;
    } catch (error) {
        console.error('❌ Database initialization failed:', error.message);
        throw error;
    }
}

/**
 * Run database migrations for schema updates
 */
function runMigrations() {
    try {
        const columns = db.prepare("PRAGMA table_info(inspections)").all();

        // Add booking_ref_number if missing
        if (!columns.some(c => c.name === 'booking_ref_number')) {
            db.exec("ALTER TABLE inspections ADD COLUMN booking_ref_number TEXT");
            console.log('✅ Migration: Added booking_ref_number column');
        }

        // Add client_name if missing
        if (!columns.some(c => c.name === 'client_name')) {
            db.exec("ALTER TABLE inspections ADD COLUMN client_name TEXT");
            console.log('✅ Migration: Added client_name column');
        }

        // Add new inspection fields
        const newFields = ['mfg_year', 'classification', 'csc_due', 'tare_payload', 'survey_date_time', 'stack_type'];
        newFields.forEach(field => {
            if (!columns.some(c => c.name === field)) {
                db.exec(`ALTER TABLE inspections ADD COLUMN ${field} TEXT`);
                console.log(`✅ Migration: Added ${field} column`);
            }
        });

        // Create jobs table if missing
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='jobs'").get();
        if (!tables) {
            db.exec(`
                CREATE TABLE IF NOT EXISTS jobs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    booking_ref TEXT NOT NULL,
                    client_name TEXT,
                    shipping_line_id INTEGER REFERENCES shipping_lines(id),
                    container_type_id INTEGER REFERENCES container_types(id),
                    container_count INTEGER DEFAULT 1,
                    place TEXT,
                    remarks TEXT,
                    assigned_to INTEGER REFERENCES users(id),
                    status TEXT CHECK(status IN ('not_assigned', 'pending', 'in_progress', 'completed')) DEFAULT 'not_assigned',
                    created_by INTEGER REFERENCES users(id),
                    completed_at DATETIME,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `);
            console.log('✅ Migration: Created jobs table');
        }
    } catch (error) {
        console.error('Migration warning:', error.message);
    }
}

/**
 * Get the database instance
 * @returns {Database} SQLite database instance
 */
function getDatabase() {
    if (!db) {
        return initializeDatabase();
    }
    return db;
}

/**
 * Close the database connection
 */
function closeDatabase() {
    if (db) {
        db.close();
        db = null;
        console.log('Database connection closed');
    }
}

/**
 * Run a SELECT query and return all results
 * @param {string} sql - SQL query
 * @param {object} params - Query parameters
 * @returns {Array} Query results
 */
function queryAll(sql, params = {}) {
    const stmt = getDatabase().prepare(sql);
    return stmt.all(params);
}

/**
 * Run a SELECT query and return first result
 * @param {string} sql - SQL query
 * @param {object} params - Query parameters
 * @returns {object|undefined} First result or undefined
 */
function queryOne(sql, params = {}) {
    const stmt = getDatabase().prepare(sql);
    return stmt.get(params);
}

/**
 * Run an INSERT/UPDATE/DELETE query
 * @param {string} sql - SQL query
 * @param {object} params - Query parameters
 * @returns {object} Result with changes and lastInsertRowid
 */
function run(sql, params = {}) {
    const stmt = getDatabase().prepare(sql);
    return stmt.run(params);
}

/**
 * Create an audit log entry
 * @param {number} userId - User performing the action
 * @param {string} action - Action type (CREATE, UPDATE, DELETE)
 * @param {string} tableName - Table affected
 * @param {number} recordId - Record ID affected
 * @param {object} oldValues - Previous values (for UPDATE/DELETE)
 * @param {object} newValues - New values (for CREATE/UPDATE)
 * @param {string} ipAddress - Client IP address
 * @param {string} userAgent - Client user agent
 */
function createAuditLog(userId, action, tableName, recordId, oldValues, newValues, ipAddress, userAgent) {
    const sql = `
        INSERT INTO audit_log (user_id, action, table_name, record_id, old_values, new_values, ip_address, user_agent)
        VALUES (@userId, @action, @tableName, @recordId, @oldValues, @newValues, @ipAddress, @userAgent)
    `;

    run(sql, {
        userId,
        action,
        tableName,
        recordId,
        oldValues: oldValues ? JSON.stringify(oldValues) : null,
        newValues: newValues ? JSON.stringify(newValues) : null,
        ipAddress,
        userAgent
    });
}

module.exports = {
    initializeDatabase,
    getDatabase,
    closeDatabase,
    queryAll,
    queryOne,
    run,
    createAuditLog
};
