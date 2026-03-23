/**
 * Database Seed Script
 * Creates real users as per requirements
 * 
 * Run with: node database/seed.js
 */

const bcrypt = require('bcryptjs');
const path = require('path');

// Import database module
const { initializeDatabase, queryOne, run, queryAll } = require('./db');

// Users as per requirements
const users = [
    // Office Support
    {
        username: 'support',
        email: 'support@tvsscs.com',
        password: 'support123',
        full_name: 'Office Support',
        role: 'office_support',
        phone: '+91 9000000001',
        assigned_yard: null
    },
    // Admin
    {
        username: 'admin',
        email: 'admin@tvsscs.com',
        password: 'admin123',
        full_name: 'Administrator',
        role: 'admin',
        phone: '+91 9000000002',
        assigned_yard: null
    },
    // Inspectors / Surveyors
    {
        username: 'inspector1',
        email: 'sureshbabu@tvsscs.com',
        password: 'inspector123',
        full_name: 'Suresh Babu',
        role: 'inspector',
        phone: '+91 9000000003',
        assigned_yard: 'Main Depot'
    },
    {
        username: 'inspector2',
        email: 'arun@tvsscs.com',
        password: 'inspector123',
        full_name: 'Arun',
        role: 'inspector',
        phone: '+91 9000000004',
        assigned_yard: 'Main Depot'
    },
    {
        username: 'inspector3',
        email: 'vasanth@tvsscs.com',
        password: 'inspector123',
        full_name: 'Vasanth',
        role: 'inspector',
        phone: '+91 9000000005',
        assigned_yard: 'Secondary Depot'
    }
];

async function seedUsers() {
    console.log('🌱 Starting database seed...\n');

    try {
        // Initialize database
        initializeDatabase();

        for (const user of users) {
            // Check if user already exists
            const existing = queryOne(
                'SELECT id FROM users WHERE username = @username OR email = @email',
                { username: user.username, email: user.email }
            );

            if (existing) {
                console.log(`⏭️  User "${user.username}" already exists, skipping...`);
                continue;
            }

            // Hash password
            const salt = await bcrypt.genSalt(10);
            const password_hash = await bcrypt.hash(user.password, salt);

            // Insert user
            run(`
                INSERT INTO users (username, email, password_hash, full_name, role, phone, assigned_yard)
                VALUES (@username, @email, @password_hash, @full_name, @role, @phone, @assigned_yard)
            `, {
                username: user.username,
                email: user.email,
                password_hash,
                full_name: user.full_name,
                role: user.role,
                phone: user.phone,
                assigned_yard: user.assigned_yard
            });

            console.log(`✅ Created user: ${user.username} (${user.role})`);
        }

        console.log('\n' + '='.repeat(60));
        console.log('📋 LOGIN CREDENTIALS');
        console.log('='.repeat(60));
        console.log('\n| Role           | Username     | Password       |');
        console.log('|----------------|--------------|----------------|');
        console.log('| Office Support | support      | support123     |');
        console.log('| Admin          | admin        | admin123       |');
        console.log('| Inspector      | inspector1   | inspector123   |');
        console.log('| Inspector      | inspector2   | inspector123   |');
        console.log('| Inspector      | inspector3   | inspector123   |');
        console.log('\n✅ Database seeding complete!\n');

        // Show all users
        const allUsers = queryAll('SELECT id, username, email, role, assigned_yard FROM users');
        console.log('📊 All users in database:');
        console.table(allUsers);

    } catch (error) {
        console.error('❌ Seeding failed:', error.message);
        process.exit(1);
    }
}

// Run seeder
seedUsers();
