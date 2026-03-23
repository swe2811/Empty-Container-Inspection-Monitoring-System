/**
 * Authentication Middleware
 * Handles JWT verification and role-based access control
 */

const jwt = require('jsonwebtoken');

// Secret key for JWT (in production, use environment variable)
const JWT_SECRET = process.env.JWT_SECRET || 'container-inspection-secret-key-2024';
const JWT_EXPIRES_IN = '24h';

/**
 * Generate JWT token for a user
 * @param {object} user - User object
 * @returns {string} JWT token
 */
function generateToken(user) {
    return jwt.sign(
        {
            id: user.id,
            username: user.username,
            email: user.email,
            role: user.role,
            full_name: user.full_name
        },
        JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );
}

/**
 * Verify JWT token middleware
 * Extracts user from token and attaches to request
 */
function verifyToken(req, res, next) {
    // Get token from header
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Access token required'
        });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: 'Token expired, please login again'
            });
        }
        return res.status(403).json({
            success: false,
            message: 'Invalid token'
        });
    }
}

/**
 * Role-based access control middleware
 * @param  {...string} allowedRoles - Roles allowed to access the route
 */
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Authentication required'
            });
        }

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: 'Insufficient permissions'
            });
        }

        next();
    };
}

/**
 * Admin only middleware
 */
const adminOnly = requireRole('admin');

/**
 * Inspector and Admin middleware
 */
const inspectorOrAdmin = requireRole('inspector', 'admin');

/**
 * All authenticated users middleware
 */
const allRoles = requireRole('admin', 'inspector', 'office_support');

module.exports = {
    JWT_SECRET,
    generateToken,
    verifyToken,
    requireRole,
    adminOnly,
    inspectorOrAdmin,
    allRoles
};
