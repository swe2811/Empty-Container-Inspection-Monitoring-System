/**
 * Authentication Routes
 * Handles user login, registration, and profile management
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const { queryOne, queryAll, run, createAuditLog } = require('../database/db');
const { generateToken, verifyToken, adminOnly } = require('../middleware/auth');

/**
 * POST /api/auth/register
 * Register a new user
 */
router.post('/register', async (req, res) => {
    try {
        const { username, email, password, full_name, role, phone, assigned_yard } = req.body;

        // Validate required fields
        if (!username || !email || !password || !full_name) {
            return res.status(400).json({
                success: false,
                message: 'Username, email, password, and full name are required'
            });
        }

        // Check if user already exists
        const existingUser = queryOne(
            'SELECT id FROM users WHERE username = @username OR email = @email',
            { username, email }
        );

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: 'Username or email already exists'
            });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const password_hash = await bcrypt.hash(password, salt);

        // Insert user
        const result = run(`
            INSERT INTO users (username, email, password_hash, full_name, role, phone, assigned_yard)
            VALUES (@username, @email, @password_hash, @full_name, @role, @phone, @assigned_yard)
        `, {
            username,
            email,
            password_hash,
            full_name,
            role: role || 'inspector',
            phone: phone || null,
            assigned_yard: assigned_yard || null
        });

        // Create audit log
        createAuditLog(
            result.lastInsertRowid,
            'CREATE',
            'users',
            result.lastInsertRowid,
            null,
            { username, email, full_name, role: role || 'inspector' },
            req.ip,
            req.headers['user-agent']
        );

        res.status(201).json({
            success: true,
            message: 'User registered successfully',
            userId: result.lastInsertRowid
        });

    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({
            success: false,
            message: 'Registration failed',
            error: error.message
        });
    }
});

/**
 * POST /api/auth/login
 * User login
 */
router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;

        // Validate required fields
        if (!username || !password) {
            return res.status(400).json({
                success: false,
                message: 'Username and password are required'
            });
        }

        // Find user
        const user = queryOne(
            'SELECT * FROM users WHERE username = @username OR email = @username',
            { username }
        );

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid credentials'
            });
        }

        // Check if user is active
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                message: 'Account is deactivated. Contact administrator.'
            });
        }

        // Verify password
        const isValidPassword = await bcrypt.compare(password, user.password_hash);

        if (!isValidPassword) {
            return res.status(401).json({
                success: false,
                message: 'Invalid credentials'
            });
        }

        // Generate token
        const token = generateToken(user);

        // Create audit log
        createAuditLog(
            user.id,
            'LOGIN',
            'users',
            user.id,
            null,
            { login_time: new Date().toISOString() },
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                full_name: user.full_name,
                role: user.role,
                assigned_yard: user.assigned_yard
            }
        });

    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Login failed',
            error: error.message
        });
    }
});

/**
 * GET /api/auth/profile
 * Get current user profile
 */
router.get('/profile', verifyToken, (req, res) => {
    try {
        const user = queryOne(
            'SELECT id, username, email, full_name, role, phone, assigned_yard, created_at FROM users WHERE id = @id',
            { id: req.user.id }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.json({
            success: true,
            user
        });

    } catch (error) {
        console.error('Profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get profile',
            error: error.message
        });
    }
});

/**
 * PUT /api/auth/profile
 * Update current user profile
 */
router.put('/profile', verifyToken, async (req, res) => {
    try {
        const { full_name, email, phone, current_password, new_password } = req.body;

        // Get current user
        const user = queryOne('SELECT * FROM users WHERE id = @id', { id: req.user.id });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        // If changing password, verify current password
        let password_hash = user.password_hash;
        if (new_password) {
            if (!current_password) {
                return res.status(400).json({
                    success: false,
                    message: 'Current password required to set new password'
                });
            }

            const isValid = await bcrypt.compare(current_password, user.password_hash);
            if (!isValid) {
                return res.status(401).json({
                    success: false,
                    message: 'Current password is incorrect'
                });
            }

            const salt = await bcrypt.genSalt(10);
            password_hash = await bcrypt.hash(new_password, salt);
        }

        // Update user
        run(`
            UPDATE users 
            SET full_name = @full_name, 
                email = @email, 
                phone = @phone, 
                password_hash = @password_hash,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
        `, {
            id: req.user.id,
            full_name: full_name || user.full_name,
            email: email || user.email,
            phone: phone || user.phone,
            password_hash
        });

        res.json({
            success: true,
            message: 'Profile updated successfully'
        });

    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update profile',
            error: error.message
        });
    }
});

/**
 * GET /api/auth/users
 * Get all users (Admin only)
 */
router.get('/users', verifyToken, adminOnly, (req, res) => {
    try {
        const users = queryAll(`
            SELECT id, username, email, full_name, role, phone, assigned_yard, is_active, created_at
            FROM users
            ORDER BY created_at DESC
        `);

        res.json({
            success: true,
            users
        });

    } catch (error) {
        console.error('Get users error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get users',
            error: error.message
        });
    }
});

/**
 * PUT /api/auth/users/:id
 * Update user (Admin only)
 */
router.put('/users/:id', verifyToken, adminOnly, (req, res) => {
    try {
        const { id } = req.params;
        const { role, assigned_yard, is_active } = req.body;

        const user = queryOne('SELECT * FROM users WHERE id = @id', { id });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        run(`
            UPDATE users 
            SET role = @role, 
                assigned_yard = @assigned_yard, 
                is_active = @is_active,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
        `, {
            id,
            role: role !== undefined ? role : user.role,
            assigned_yard: assigned_yard !== undefined ? assigned_yard : user.assigned_yard,
            is_active: is_active !== undefined ? (is_active ? 1 : 0) : user.is_active
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'UPDATE',
            'users',
            parseInt(id),
            { role: user.role, assigned_yard: user.assigned_yard, is_active: user.is_active },
            { role, assigned_yard, is_active },
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'User updated successfully'
        });

    } catch (error) {
        console.error('Update user error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update user',
            error: error.message
        });
    }
});

/**
 * GET /api/auth/inspectors
 * Get all inspectors (for assignment)
 */
router.get('/inspectors', verifyToken, (req, res) => {
    try {
        const inspectors = queryAll(`
            SELECT id, username, full_name, assigned_yard
            FROM users
            WHERE role = 'inspector' AND is_active = 1
            ORDER BY full_name
        `);

        res.json({
            success: true,
            inspectors
        });

    } catch (error) {
        console.error('Get inspectors error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get inspectors',
            error: error.message
        });
    }
});

module.exports = router;
