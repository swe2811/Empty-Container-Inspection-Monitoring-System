-- Empty Container Inspection Database Schema

-- Users table with role-based access
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT CHECK(role IN ('admin', 'inspector', 'office_support')) NOT NULL DEFAULT 'inspector',
    phone TEXT,
    assigned_yard TEXT,
    is_active INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Container types reference table
CREATE TABLE IF NOT EXISTS container_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    description TEXT NOT NULL
);

-- Shipping lines reference table
CREATE TABLE IF NOT EXISTS shipping_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    is_active INTEGER DEFAULT 1
);

-- Yards/Depots reference table
CREATE TABLE IF NOT EXISTS yards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    location TEXT,
    is_active INTEGER DEFAULT 1
);

-- Container inspections table
CREATE TABLE IF NOT EXISTS inspections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    container_number TEXT NOT NULL,
    booking_ref_number TEXT,
    client_name TEXT,
    container_type_id INTEGER REFERENCES container_types(id),
    shipping_line_id INTEGER REFERENCES shipping_lines(id),
    yard_id INTEGER REFERENCES yards(id),
    inspector_id INTEGER REFERENCES users(id),
    inspection_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    status TEXT CHECK(status IN ('pending', 'approved', 'rejected', 'draft')) DEFAULT 'pending',
    approval_remarks TEXT,
    approved_by INTEGER REFERENCES users(id),
    approved_at DATETIME,
    latitude REAL,
    longitude REAL,
    sync_status TEXT CHECK(sync_status IN ('synced', 'pending', 'failed')) DEFAULT 'synced',
    mfg_year TEXT,
    classification TEXT,
    csc_due TEXT,
    tare_payload TEXT,
    survey_date_time TEXT,
    stack_type TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Jobs / Task Assignment table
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
);

-- Damage locations reference
CREATE TABLE IF NOT EXISTS damage_locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT
);

-- Damage types reference
CREATE TABLE IF NOT EXISTS damage_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL
);

-- Damages table
CREATE TABLE IF NOT EXISTS damages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspection_id INTEGER REFERENCES inspections(id) ON DELETE CASCADE,
    damage_location_id INTEGER REFERENCES damage_locations(id),
    damage_type_id INTEGER REFERENCES damage_types(id),
    severity TEXT CHECK(severity IN ('minor', 'major')) NOT NULL,
    remarks TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Photos table
CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    damage_id INTEGER REFERENCES damages(id) ON DELETE CASCADE,
    inspection_id INTEGER REFERENCES inspections(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    file_name TEXT NOT NULL,
    file_size INTEGER,
    mime_type TEXT DEFAULT 'image/jpeg',
    latitude REAL,
    longitude REAL,
    captured_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    container_number TEXT,
    is_compressed INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Audit log for compliance
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL,
    table_name TEXT NOT NULL,
    record_id INTEGER,
    old_values TEXT,
    new_values TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Insert default container types
INSERT OR IGNORE INTO container_types (code, description) VALUES
    ('20GP', '20ft General Purpose'),
    ('40GP', '40ft General Purpose'),
    ('40HC', '40ft High Cube'),
    ('20RF', '20ft Reefer'),
    ('40RF', '40ft Reefer'),
    ('20OT', '20ft Open Top'),
    ('40OT', '40ft Open Top'),
    ('20FR', '20ft Flat Rack'),
    ('40FR', '40ft Flat Rack'),
    ('20TK', '20ft Tank');

-- Insert default shipping lines
INSERT OR IGNORE INTO shipping_lines (code, name) VALUES
    ('MSC', 'Mediterranean Shipping Company'),
    ('MAERSK', 'Maersk Line'),
    ('COSCO', 'COSCO Shipping'),
    ('CMA', 'CMA CGM'),
    ('HAPAG', 'Hapag-Lloyd'),
    ('ONE', 'Ocean Network Express'),
    ('EVERGREEN', 'Evergreen Marine'),
    ('YANGMING', 'Yang Ming Marine'),
    ('HMM', 'Hyundai Merchant Marine'),
    ('ZIM', 'ZIM Integrated Shipping');

-- Insert default damage locations
INSERT OR IGNORE INTO damage_locations (code, name, description) VALUES
    ('DOOR_L', 'Left Door', 'Left door panel'),
    ('DOOR_R', 'Right Door', 'Right door panel'),
    ('ROOF', 'Roof', 'Top panel/roof'),
    ('SIDE_L', 'Left Side Panel', 'Left side wall'),
    ('SIDE_R', 'Right Side Panel', 'Right side wall'),
    ('FRONT', 'Front Panel', 'Front wall'),
    ('FLOOR', 'Floor', 'Container floor'),
    ('UNDER', 'Understructure', 'Bottom rails and cross members'),
    ('CORNER_FL', 'Front Left Corner', 'Front left corner casting'),
    ('CORNER_FR', 'Front Right Corner', 'Front right corner casting'),
    ('CORNER_RL', 'Rear Left Corner', 'Rear left corner casting'),
    ('CORNER_RR', 'Rear Right Corner', 'Rear right corner casting');

-- Insert default damage types
INSERT OR IGNORE INTO damage_types (code, name) VALUES
    ('DENT', 'Dent'),
    ('RUST', 'Rust/Corrosion'),
    ('HOLE', 'Hole/Perforation'),
    ('SCRATCH', 'Scratch'),
    ('BENT', 'Bent/Deformed'),
    ('CRACK', 'Crack'),
    ('MISSING', 'Missing Part'),
    ('WORN', 'Worn/Deteriorated');

-- Insert sample yards
INSERT OR IGNORE INTO yards (code, name, location) VALUES
    ('YARD01', 'Main Depot', 'Port Area, Terminal 1'),
    ('YARD02', 'Secondary Depot', 'Industrial Zone'),
    ('YARD03', 'Inland Container Depot', 'Highway Junction');

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_inspections_container ON inspections(container_number);
CREATE INDEX IF NOT EXISTS idx_inspections_status ON inspections(status);
CREATE INDEX IF NOT EXISTS idx_inspections_date ON inspections(inspection_date);
CREATE INDEX IF NOT EXISTS idx_damages_inspection ON damages(inspection_id);
CREATE INDEX IF NOT EXISTS idx_photos_damage ON photos(damage_id);
CREATE INDEX IF NOT EXISTS idx_photos_inspection ON photos(inspection_id);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_table ON audit_log(table_name);
