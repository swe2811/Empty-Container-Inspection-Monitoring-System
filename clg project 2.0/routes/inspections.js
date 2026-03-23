/**
 * Inspections Routes
 * CRUD operations for container inspections
 */

const express = require('express');
const router = express.Router();
const { queryOne, queryAll, run, createAuditLog } = require('../database/db');
const { verifyToken, inspectorOrAdmin, adminOnly, allRoles } = require('../middleware/auth');

/**
 * GET /api/inspections
 * Get all inspections with filters
 */
router.get('/', verifyToken, allRoles, (req, res) => {
    try {
        const { status, inspector_id, yard_id, from_date, to_date, container_number } = req.query;

        let sql = `
            SELECT 
                i.*,
                u.full_name as inspector_name,
                ct.code as container_type_code,
                ct.description as container_type_desc,
                sl.code as shipping_line_code,
                sl.name as shipping_line_name,
                y.name as yard_name,
                (SELECT COUNT(*) FROM damages WHERE inspection_id = i.id) as damage_count,
                (SELECT COUNT(*) FROM photos WHERE inspection_id = i.id) as photo_count
            FROM inspections i
            LEFT JOIN users u ON i.inspector_id = u.id
            LEFT JOIN container_types ct ON i.container_type_id = ct.id
            LEFT JOIN shipping_lines sl ON i.shipping_line_id = sl.id
            LEFT JOIN yards y ON i.yard_id = y.id
            WHERE 1=1
        `;

        const params = {};

        // Apply filters
        if (status) {
            sql += ' AND i.status = @status';
            params.status = status;
        }

        if (inspector_id) {
            sql += ' AND i.inspector_id = @inspector_id';
            params.inspector_id = inspector_id;
        }

        // For inspectors, only show their own inspections
        if (req.user.role === 'inspector') {
            sql += ' AND i.inspector_id = @current_user_id';
            params.current_user_id = req.user.id;
        }

        if (yard_id) {
            sql += ' AND i.yard_id = @yard_id';
            params.yard_id = yard_id;
        }

        if (from_date) {
            sql += ' AND DATE(i.inspection_date) >= @from_date';
            params.from_date = from_date;
        }

        if (to_date) {
            sql += ' AND DATE(i.inspection_date) <= @to_date';
            params.to_date = to_date;
        }

        if (container_number) {
            sql += ' AND i.container_number LIKE @container_number';
            params.container_number = `%${container_number}%`;
        }

        sql += ' ORDER BY i.created_at DESC';

        const inspections = queryAll(sql, params);

        res.json({
            success: true,
            inspections
        });

    } catch (error) {
        console.error('Get inspections error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get inspections',
            error: error.message
        });
    }
});

/**
 * GET /api/inspections/:id
 * Get single inspection with all details
 */
router.get('/:id', verifyToken, allRoles, (req, res) => {
    try {
        const { id } = req.params;

        // Get inspection
        const inspection = queryOne(`
            SELECT 
                i.*,
                u.full_name as inspector_name,
                u.email as inspector_email,
                ct.code as container_type_code,
                ct.description as container_type_desc,
                sl.code as shipping_line_code,
                sl.name as shipping_line_name,
                y.name as yard_name,
                y.location as yard_location,
                approver.full_name as approved_by_name
            FROM inspections i
            LEFT JOIN users u ON i.inspector_id = u.id
            LEFT JOIN container_types ct ON i.container_type_id = ct.id
            LEFT JOIN shipping_lines sl ON i.shipping_line_id = sl.id
            LEFT JOIN yards y ON i.yard_id = y.id
            LEFT JOIN users approver ON i.approved_by = approver.id
            WHERE i.id = @id
        `, { id });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        // Get damages with photos
        const damages = queryAll(`
            SELECT 
                d.*,
                dl.code as location_code,
                dl.name as location_name,
                dt.code as type_code,
                dt.name as type_name
            FROM damages d
            LEFT JOIN damage_locations dl ON d.damage_location_id = dl.id
            LEFT JOIN damage_types dt ON d.damage_type_id = dt.id
            WHERE d.inspection_id = @id
        `, { id });

        // Get photos for each damage
        for (const damage of damages) {
            damage.photos = queryAll(
                'SELECT * FROM photos WHERE damage_id = @damage_id',
                { damage_id: damage.id }
            );
        }

        // Get general photos (not linked to specific damage)
        const generalPhotos = queryAll(
            'SELECT * FROM photos WHERE inspection_id = @id AND damage_id IS NULL',
            { id }
        );

        res.json({
            success: true,
            inspection: {
                ...inspection,
                damages,
                generalPhotos
            }
        });

    } catch (error) {
        console.error('Get inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get inspection',
            error: error.message
        });
    }
});

/**
 * POST /api/inspections
 * Create new inspection
 */
router.post('/', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const {
            container_number,
            booking_ref_number,
            client_name,
            container_type_id,
            shipping_line_id,
            yard_id,
            latitude,
            longitude,
            status
        } = req.body;

        // Validate container number
        if (!container_number) {
            return res.status(400).json({
                success: false,
                message: 'Container number is required'
            });
        }

        // Validate container number format (e.g., ABCD1234567)
        const containerRegex = /^[A-Z]{4}\d{7}$/i;
        if (!containerRegex.test(container_number)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid container number format. Expected: 4 letters + 7 digits (e.g., MSCU1234567)'
            });
        }

        const result = run(`
            INSERT INTO inspections (
                container_number, booking_ref_number, client_name, container_type_id, shipping_line_id, yard_id,
                inspector_id, latitude, longitude, status,
                mfg_year, classification, csc_due, tare_payload, survey_date_time, stack_type
            ) VALUES (
                @container_number, @booking_ref_number, @client_name, @container_type_id, @shipping_line_id, @yard_id,
                @inspector_id, @latitude, @longitude, @status,
                @mfg_year, @classification, @csc_due, @tare_payload, @survey_date_time, @stack_type
            )
        `, {
            container_number: container_number.toUpperCase(),
            booking_ref_number: booking_ref_number || null,
            client_name: client_name || null,
            container_type_id: container_type_id || null,
            shipping_line_id: shipping_line_id || null,
            yard_id: yard_id || null,
            inspector_id: req.user.id,
            latitude: latitude || null,
            longitude: longitude || null,
            status: status || 'draft',
            mfg_year: req.body.mfg_year || null,
            classification: req.body.classification || null,
            csc_due: req.body.csc_due || null,
            tare_payload: req.body.tare_payload || null,
            survey_date_time: req.body.survey_date_time || null,
            stack_type: req.body.stack_type || null
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'CREATE',
            'inspections',
            result.lastInsertRowid,
            null,
            { container_number: container_number.toUpperCase() },
            req.ip,
            req.headers['user-agent']
        );

        res.status(201).json({
            success: true,
            message: 'Inspection created successfully',
            inspectionId: result.lastInsertRowid
        });

    } catch (error) {
        console.error('Create inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create inspection',
            error: error.message
        });
    }
});

/**
 * PUT /api/inspections/:id
 * Update inspection
 */
router.put('/:id', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const { id } = req.params;
        const {
            container_number,
            booking_ref_number,
            client_name,
            container_type_id,
            shipping_line_id,
            yard_id,
            latitude,
            longitude,
            status
        } = req.body;

        // Get existing inspection
        const existing = queryOne('SELECT * FROM inspections WHERE id = @id', { id });

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        // Only allow editing if not approved (unless admin)
        if (existing.status === 'approved' && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Cannot edit approved inspection'
            });
        }

        run(`
            UPDATE inspections SET
                container_number = @container_number,
                booking_ref_number = @booking_ref_number,
                client_name = @client_name,
                container_type_id = @container_type_id,
                shipping_line_id = @shipping_line_id,
                yard_id = @yard_id,
                latitude = @latitude,
                longitude = @longitude,
                status = @status,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
        `, {
            id,
            container_number: container_number || existing.container_number,
            booking_ref_number: booking_ref_number !== undefined ? booking_ref_number : existing.booking_ref_number,
            client_name: client_name !== undefined ? client_name : existing.client_name,
            container_type_id: container_type_id !== undefined ? container_type_id : existing.container_type_id,
            shipping_line_id: shipping_line_id !== undefined ? shipping_line_id : existing.shipping_line_id,
            yard_id: yard_id !== undefined ? yard_id : existing.yard_id,
            latitude: latitude !== undefined ? latitude : existing.latitude,
            longitude: longitude !== undefined ? longitude : existing.longitude,
            status: status || existing.status
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'UPDATE',
            'inspections',
            parseInt(id),
            existing,
            req.body,
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Inspection updated successfully'
        });

    } catch (error) {
        console.error('Update inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update inspection',
            error: error.message
        });
    }
});

/**
 * POST /api/inspections/:id/submit
 * Submit inspection for review
 */
router.post('/:id/submit', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const { id } = req.params;

        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        // Check if there's at least one photo
        const photos = queryOne(
            'SELECT COUNT(*) as count FROM photos WHERE inspection_id = @id',
            { id }
        );

        if (photos.count === 0) {
            return res.status(400).json({
                success: false,
                message: 'At least one photo is required to submit inspection'
            });
        }

        run(`
            UPDATE inspections SET status = 'pending', updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
        `, { id });

        res.json({
            success: true,
            message: 'Inspection submitted for review'
        });

    } catch (error) {
        console.error('Submit inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit inspection',
            error: error.message
        });
    }
});

/**
 * POST /api/inspections/:id/approve
 * Approve inspection (Admin/Office Support only)
 */
router.post('/:id/approve', verifyToken, (req, res) => {
    try {
        if (req.user.role === 'inspector') {
            return res.status(403).json({
                success: false,
                message: 'Inspectors cannot approve inspections'
            });
        }

        const { id } = req.params;
        const { remarks } = req.body;

        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        run(`
            UPDATE inspections SET 
                status = 'approved',
                approved_by = @approved_by,
                approved_at = CURRENT_TIMESTAMP,
                approval_remarks = @remarks,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
        `, {
            id,
            approved_by: req.user.id,
            remarks: remarks || null
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'APPROVE',
            'inspections',
            parseInt(id),
            { status: inspection.status },
            { status: 'approved', remarks },
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Inspection approved successfully'
        });

    } catch (error) {
        console.error('Approve inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to approve inspection',
            error: error.message
        });
    }
});

/**
 * POST /api/inspections/:id/reject
 * Reject inspection (Admin/Office Support only)
 */
router.post('/:id/reject', verifyToken, (req, res) => {
    try {
        if (req.user.role === 'inspector') {
            return res.status(403).json({
                success: false,
                message: 'Inspectors cannot reject inspections'
            });
        }

        const { id } = req.params;
        const { remarks } = req.body;

        if (!remarks) {
            return res.status(400).json({
                success: false,
                message: 'Remarks are required when rejecting'
            });
        }

        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        run(`
            UPDATE inspections SET 
                status = 'rejected',
                approved_by = @approved_by,
                approved_at = CURRENT_TIMESTAMP,
                approval_remarks = @remarks,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = @id
        `, {
            id,
            approved_by: req.user.id,
            remarks
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'REJECT',
            'inspections',
            parseInt(id),
            { status: inspection.status },
            { status: 'rejected', remarks },
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Inspection rejected'
        });

    } catch (error) {
        console.error('Reject inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to reject inspection',
            error: error.message
        });
    }
});

/**
 * DELETE /api/inspections/:id
 * Delete inspection (Admin only)
 */
router.delete('/:id', verifyToken, adminOnly, (req, res) => {
    try {
        const { id } = req.params;

        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        // Delete related photos, damages first (cascade should handle, but explicit is safer)
        run('DELETE FROM photos WHERE inspection_id = @id', { id });
        run('DELETE FROM damages WHERE inspection_id = @id', { id });
        run('DELETE FROM inspections WHERE id = @id', { id });

        // Create audit log
        createAuditLog(
            req.user.id,
            'DELETE',
            'inspections',
            parseInt(id),
            inspection,
            null,
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Inspection deleted successfully'
        });

    } catch (error) {
        console.error('Delete inspection error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete inspection',
            error: error.message
        });
    }
});

/**
 * GET /api/reference/container-types
 * Get all container types
 */
router.get('/reference/container-types', (req, res) => {
    try {
        const types = queryAll('SELECT * FROM container_types ORDER BY code');
        res.json({ success: true, containerTypes: types });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * GET /api/reference/shipping-lines
 * Get all shipping lines
 */
router.get('/reference/shipping-lines', (req, res) => {
    try {
        const lines = queryAll('SELECT * FROM shipping_lines WHERE is_active = 1 ORDER BY name');
        res.json({ success: true, shippingLines: lines });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * GET /api/reference/yards
 * Get all yards
 */
router.get('/reference/yards', (req, res) => {
    try {
        const yards = queryAll('SELECT * FROM yards WHERE is_active = 1 ORDER BY name');
        res.json({ success: true, yards: yards });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * GET /api/reference/damage-locations
 * Get all damage locations
 */
router.get('/reference/damage-locations', (req, res) => {
    try {
        const locations = queryAll('SELECT * FROM damage_locations ORDER BY name');
        res.json({ success: true, damageLocations: locations });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * GET /api/reference/damage-types
 * Get all damage types
 */
router.get('/reference/damage-types', (req, res) => {
    try {
        const types = queryAll('SELECT * FROM damage_types ORDER BY name');
        res.json({ success: true, damageTypes: types });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
