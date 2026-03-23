/**
 * Damages Routes
 * CRUD operations for damage reports
 */

const express = require('express');
const router = express.Router();
const { queryOne, queryAll, run, createAuditLog } = require('../database/db');
const { verifyToken, inspectorOrAdmin, adminOnly } = require('../middleware/auth');

/**
 * GET /api/damages/:inspectionId
 * Get all damages for an inspection
 */
router.get('/:inspectionId', verifyToken, (req, res) => {
    try {
        const { inspectionId } = req.params;

        const damages = queryAll(`
            SELECT 
                d.*,
                dl.code as location_code,
                dl.name as location_name,
                dl.description as location_description,
                dt.code as type_code,
                dt.name as type_name
            FROM damages d
            LEFT JOIN damage_locations dl ON d.damage_location_id = dl.id
            LEFT JOIN damage_types dt ON d.damage_type_id = dt.id
            WHERE d.inspection_id = @inspectionId
            ORDER BY d.created_at
        `, { inspectionId });

        // Get photos for each damage
        for (const damage of damages) {
            damage.photos = queryAll(
                'SELECT id, file_name, file_path, captured_at FROM photos WHERE damage_id = @damageId',
                { damageId: damage.id }
            );
        }

        res.json({
            success: true,
            damages
        });

    } catch (error) {
        console.error('Get damages error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get damages',
            error: error.message
        });
    }
});

/**
 * POST /api/damages/:inspectionId
 * Add damage to inspection
 */
router.post('/:inspectionId', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const { inspectionId } = req.params;
        const { damage_location_id, damage_type_id, severity, remarks } = req.body;

        // Verify inspection exists and is editable
        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id: inspectionId });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        if (inspection.status === 'approved' && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Cannot modify approved inspection'
            });
        }

        // Validate required fields
        if (!damage_location_id || !damage_type_id || !severity) {
            return res.status(400).json({
                success: false,
                message: 'Damage location, type, and severity are required'
            });
        }

        const result = run(`
            INSERT INTO damages (inspection_id, damage_location_id, damage_type_id, severity, remarks)
            VALUES (@inspectionId, @damage_location_id, @damage_type_id, @severity, @remarks)
        `, {
            inspectionId,
            damage_location_id,
            damage_type_id,
            severity,
            remarks: remarks || null
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'CREATE',
            'damages',
            result.lastInsertRowid,
            null,
            { inspectionId, damage_location_id, damage_type_id, severity },
            req.ip,
            req.headers['user-agent']
        );

        res.status(201).json({
            success: true,
            message: 'Damage added successfully',
            damageId: result.lastInsertRowid
        });

    } catch (error) {
        console.error('Add damage error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to add damage',
            error: error.message
        });
    }
});

/**
 * PUT /api/damages/:id
 * Update damage
 */
router.put('/:id', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const { id } = req.params;
        const { damage_location_id, damage_type_id, severity, remarks } = req.body;

        const damage = queryOne('SELECT * FROM damages WHERE id = @id', { id });

        if (!damage) {
            return res.status(404).json({
                success: false,
                message: 'Damage not found'
            });
        }

        // Check inspection status
        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id: damage.inspection_id });

        if (inspection.status === 'approved' && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Cannot modify damage in approved inspection'
            });
        }

        run(`
            UPDATE damages SET
                damage_location_id = @damage_location_id,
                damage_type_id = @damage_type_id,
                severity = @severity,
                remarks = @remarks
            WHERE id = @id
        `, {
            id,
            damage_location_id: damage_location_id || damage.damage_location_id,
            damage_type_id: damage_type_id || damage.damage_type_id,
            severity: severity || damage.severity,
            remarks: remarks !== undefined ? remarks : damage.remarks
        });

        res.json({
            success: true,
            message: 'Damage updated successfully'
        });

    } catch (error) {
        console.error('Update damage error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update damage',
            error: error.message
        });
    }
});

/**
 * DELETE /api/damages/:id
 * Delete damage
 */
router.delete('/:id', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const { id } = req.params;

        const damage = queryOne('SELECT * FROM damages WHERE id = @id', { id });

        if (!damage) {
            return res.status(404).json({
                success: false,
                message: 'Damage not found'
            });
        }

        // Check inspection status
        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id: damage.inspection_id });

        if (inspection.status === 'approved' && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Cannot delete damage from approved inspection'
            });
        }

        // Delete associated photos first
        run('DELETE FROM photos WHERE damage_id = @id', { id });
        run('DELETE FROM damages WHERE id = @id', { id });

        // Create audit log
        createAuditLog(
            req.user.id,
            'DELETE',
            'damages',
            parseInt(id),
            damage,
            null,
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Damage deleted successfully'
        });

    } catch (error) {
        console.error('Delete damage error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete damage',
            error: error.message
        });
    }
});

module.exports = router;
