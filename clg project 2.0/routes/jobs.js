/**
 * Jobs Routes
 * Task assignment workflow: Office Support creates → Admin assigns → Inspector completes
 */

const express = require('express');
const router = express.Router();
const { queryOne, queryAll, run, createAuditLog } = require('../database/db');
const { verifyToken, allRoles, adminOnly } = require('../middleware/auth');

/**
 * GET /api/jobs
 * Get all jobs with filters
 */
router.get('/', verifyToken, allRoles, (req, res) => {
    try {
        const { status, assigned_to, from_date, to_date } = req.query;

        let sql = `
            SELECT 
                j.*,
                sl.code as shipping_line_code,
                sl.name as shipping_line_name,
                ct.code as container_type_code,
                ct.description as container_type_desc,
                u.full_name as assigned_to_name,
                creator.full_name as created_by_name
            FROM jobs j
            LEFT JOIN shipping_lines sl ON j.shipping_line_id = sl.id
            LEFT JOIN container_types ct ON j.container_type_id = ct.id
            LEFT JOIN users u ON j.assigned_to = u.id
            LEFT JOIN users creator ON j.created_by = creator.id
            WHERE 1=1
        `;

        const params = {};

        if (status) {
            sql += ' AND j.status = @status';
            params.status = status;
        }

        if (assigned_to) {
            sql += ' AND j.assigned_to = @assigned_to';
            params.assigned_to = assigned_to;
        }

        // For inspectors, only show their assigned jobs
        if (req.user.role === 'inspector') {
            sql += ' AND j.assigned_to = @current_user_id';
            params.current_user_id = req.user.id;
        }

        if (from_date) {
            sql += ' AND DATE(j.created_at) >= @from_date';
            params.from_date = from_date;
        }

        if (to_date) {
            sql += ' AND DATE(j.created_at) <= @to_date';
            params.to_date = to_date;
        }

        sql += ' ORDER BY j.created_at DESC';

        const jobs = queryAll(sql, params);

        res.json({ success: true, jobs });

    } catch (error) {
        console.error('Get jobs error:', error);
        res.status(500).json({ success: false, message: 'Failed to get jobs', error: error.message });
    }
});

/**
 * POST /api/jobs
 * Create new job (Office Support or Admin)
 */
router.post('/', verifyToken, (req, res) => {
    try {
        if (req.user.role !== 'office_support') {
            return res.status(403).json({ success: false, message: 'Only Office Support can create jobs' });
        }

        const { booking_ref, client_name, shipping_line_id, container_type_id, container_count, place, remarks } = req.body;

        if (!booking_ref) {
            return res.status(400).json({ success: false, message: 'Booking reference is required' });
        }

        const result = run(`
            INSERT INTO jobs (booking_ref, client_name, shipping_line_id, container_type_id, container_count, place, remarks, created_by, status)
            VALUES (@booking_ref, @client_name, @shipping_line_id, @container_type_id, @container_count, @place, @remarks, @created_by, 'not_assigned')
        `, {
            booking_ref,
            client_name: client_name || null,
            shipping_line_id: shipping_line_id || null,
            container_type_id: container_type_id || null,
            container_count: container_count || 1,
            place: place || null,
            remarks: remarks || null,
            created_by: req.user.id
        });

        createAuditLog(req.user.id, 'CREATE', 'jobs', result.lastInsertRowid, null, { booking_ref }, req.ip, req.headers['user-agent']);

        res.status(201).json({ success: true, message: 'Job created successfully', jobId: result.lastInsertRowid });

    } catch (error) {
        console.error('Create job error:', error);
        res.status(500).json({ success: false, message: 'Failed to create job', error: error.message });
    }
});

/**
 * PUT /api/jobs/:id/assign
 * Assign job to an inspector (Admin only)
 */
router.put('/:id/assign', verifyToken, adminOnly, (req, res) => {
    try {
        const { id } = req.params;
        const { assigned_to } = req.body;

        if (!assigned_to) {
            return res.status(400).json({ success: false, message: 'Inspector ID is required' });
        }

        const job = queryOne('SELECT * FROM jobs WHERE id = @id', { id });
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        // Verify the assigned user is an inspector
        const inspector = queryOne('SELECT * FROM users WHERE id = @id AND role = @role', { id: assigned_to, role: 'inspector' });
        if (!inspector) {
            return res.status(400).json({ success: false, message: 'Selected user is not an inspector' });
        }

        run(`
            UPDATE jobs SET 
                assigned_to = @assigned_to, 
                status = 'pending', 
                updated_at = CURRENT_TIMESTAMP 
            WHERE id = @id
        `, { id, assigned_to });

        createAuditLog(req.user.id, 'ASSIGN', 'jobs', parseInt(id), { status: job.status }, { assigned_to, status: 'pending' }, req.ip, req.headers['user-agent']);

        res.json({ success: true, message: `Job assigned to ${inspector.full_name}` });

    } catch (error) {
        console.error('Assign job error:', error);
        res.status(500).json({ success: false, message: 'Failed to assign job', error: error.message });
    }
});

/**
 * PUT /api/jobs/:id/start
 * Start working on a job (Inspector)
 */
router.put('/:id/start', verifyToken, (req, res) => {
    try {
        const { id } = req.params;
        const job = queryOne('SELECT * FROM jobs WHERE id = @id', { id });

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        if (job.assigned_to !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Not assigned to you' });
        }

        run(`UPDATE jobs SET status = 'in_progress', updated_at = CURRENT_TIMESTAMP WHERE id = @id`, { id });

        res.json({ success: true, message: 'Job started' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * PUT /api/jobs/:id/complete
 * Mark job as completed
 */
router.put('/:id/complete', verifyToken, (req, res) => {
    try {
        const { id } = req.params;
        const { remarks } = req.body;

        const job = queryOne('SELECT * FROM jobs WHERE id = @id', { id });
        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        if (job.assigned_to !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Not assigned to you' });
        }

        run(`
            UPDATE jobs SET 
                status = 'completed', 
                remarks = COALESCE(@remarks, remarks),
                completed_at = CURRENT_TIMESTAMP, 
                updated_at = CURRENT_TIMESTAMP 
            WHERE id = @id
        `, { id, remarks: remarks || null });

        createAuditLog(req.user.id, 'COMPLETE', 'jobs', parseInt(id), { status: job.status }, { status: 'completed' }, req.ip, req.headers['user-agent']);

        res.json({ success: true, message: 'Job completed' });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * DELETE /api/jobs/:id
 * Delete a job (Admin only)
 */
router.delete('/:id', verifyToken, adminOnly, (req, res) => {
    try {
        const { id } = req.params;
        const job = queryOne('SELECT * FROM jobs WHERE id = @id', { id });

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        run('DELETE FROM jobs WHERE id = @id', { id });

        createAuditLog(req.user.id, 'DELETE', 'jobs', parseInt(id), job, null, req.ip, req.headers['user-agent']);

        res.json({ success: true, message: 'Job deleted' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/**
 * GET /api/jobs/:id/whatsapp
 * Get WhatsApp share text for a job
 */
router.get('/:id/whatsapp', verifyToken, allRoles, (req, res) => {
    try {
        const { id } = req.params;

        const job = queryOne(`
            SELECT j.*, sl.name as shipping_line_name, ct.description as container_type_desc,
                   u.full_name as assigned_to_name
            FROM jobs j
            LEFT JOIN shipping_lines sl ON j.shipping_line_id = sl.id
            LEFT JOIN container_types ct ON j.container_type_id = ct.id
            LEFT JOIN users u ON j.assigned_to = u.id
            WHERE j.id = @id
        `, { id });

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const text = `📦 *Container Inspection Summary*\n\n` +
            `📋 Booking Ref: ${job.booking_ref}\n` +
            `👤 Client: ${job.client_name || 'N/A'}\n` +
            `🚢 Line: ${job.shipping_line_name || 'N/A'}\n` +
            `📦 Type: ${job.container_type_desc || 'N/A'}\n` +
            `🔢 Containers: ${job.container_count}\n` +
            `📍 Place: ${job.place || 'N/A'}\n` +
            `👷 Inspector: ${job.assigned_to_name || 'Not Assigned'}\n` +
            `📊 Status: ${job.status.replace('_', ' ').toUpperCase()}\n` +
            (job.remarks ? `💬 Remarks: ${job.remarks}\n` : '');

        const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;

        res.json({ success: true, text, whatsappUrl });

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Download job as TXT
router.get('/:id/download/txt', verifyToken, allRoles, (req, res) => {
    try {
        const { id } = req.params;
        const job = queryOne(`
            SELECT j.*, sl.name as shipping_line_name, ct.description as container_type_desc,
                   u.full_name as assigned_to_name, creator.full_name as created_by_name
            FROM jobs j
            LEFT JOIN shipping_lines sl ON j.shipping_line_id = sl.id
            LEFT JOIN container_types ct ON j.container_type_id = ct.id
            LEFT JOIN users u ON j.assigned_to = u.id
            LEFT JOIN users creator ON j.created_by = creator.id
            WHERE j.id = @id
        `, { id });

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const text = [
            '================================================',
            '        CONTAINER INSPECTION JOB SUMMARY',
            '================================================',
            '',
            `Booking Ref     : ${job.booking_ref}`,
            `Client          : ${job.client_name || 'N/A'}`,
            `Shipping Line   : ${job.shipping_line_name || 'N/A'}`,
            `Container Type  : ${job.container_type_desc || 'N/A'}`,
            `No. of Containers: ${job.container_count}`,
            `Place           : ${job.place || 'N/A'}`,
            '',
            `Inspector       : ${job.assigned_to_name || 'Not Assigned'}`,
            `Status          : ${job.status.replace('_', ' ').toUpperCase()}`,
            '',
            `Remarks         : ${job.remarks || 'None'}`,
            '',
            `Created By      : ${job.created_by_name || 'N/A'}`,
            `Created At      : ${job.created_at || 'N/A'}`,
            `Completed At    : ${job.completed_at || 'N/A'}`,
            '',
            '================================================',
            ''
        ].join('\n');

        res.setHeader('Content-Type', 'text/plain');
        res.setHeader('Content-Disposition', `attachment; filename="job_${id}_${job.booking_ref}.txt"`);
        res.send(text);

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Download job as Word doc
router.get('/:id/download/word', verifyToken, allRoles, (req, res) => {
    try {
        const { id } = req.params;
        const job = queryOne(`
            SELECT j.*, sl.name as shipping_line_name, sl.code as shipping_line_code,
                   ct.description as container_type_desc, ct.code as container_type_code,
                   u.full_name as assigned_to_name, creator.full_name as created_by_name
            FROM jobs j
            LEFT JOIN shipping_lines sl ON j.shipping_line_id = sl.id
            LEFT JOIN container_types ct ON j.container_type_id = ct.id
            LEFT JOIN users u ON j.assigned_to = u.id
            LEFT JOIN users creator ON j.created_by = creator.id
            WHERE j.id = @id
        `, { id });

        if (!job) {
            return res.status(404).json({ success: false, message: 'Job not found' });
        }

        const surveyDate = job.completed_at
            ? new Date(job.completed_at).toLocaleDateString('en-IN')
            : new Date(job.created_at).toLocaleDateString('en-IN');

        const html = `
            <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
            <head>
                <meta charset="utf-8">
                <title>Inspection Report - ${job.booking_ref}</title>
                <style>
                    body { font-family: Arial, sans-serif; font-size: 12pt; margin: 30px; }
                    table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
                    th, td { border: 1px solid #000; padding: 6px 10px; text-align: left; font-size: 11pt; }
                    th { background-color: #f5f5f5; font-weight: bold; }
                    .header-table td { border: 1px solid #000; padding: 5px 10px; }
                    .header-table td:first-child { width: 35%; font-weight: bold; }
                    .no-border { border: none !important; }
                    p { margin: 8px 0; line-height: 1.5; }
                    .section-title { font-weight: bold; margin: 15px 0 5px 0; }
                    .center { text-align: center; }
                </style>
            </head>
            <body>
                <!-- Survey Header Info -->
                <table class="header-table">
                    <tr>
                        <td>Name of the Survey applicant.</td>
                        <td colspan="2">M/s. TVS SCS Global Freight Solutions Limited, Chennai</td>
                    </tr>
                    <tr>
                        <td>Type of survey</td>
                        <td colspan="2">Condition inspection of Empty Container.</td>
                    </tr>
                    <tr>
                        <td>Place / Date of survey</td>
                        <td>${job.place || 'N/A'}</td>
                        <td>${surveyDate}</td>
                    </tr>
                    <tr>
                        <td>Line</td>
                        <td colspan="2">${job.shipping_line_name || job.shipping_line_code || 'N/A'}</td>
                    </tr>
                </table>

                <p>The following container was inspected by us in stack to the extent possible and found in satisfactory
                condition except for normal wear &amp; tear. Fit for stuffing / transportation subject to internal cleaning
                with clean and fresh water.</p>

                <!-- Booking & Shipper -->
                <table>
                    <tr>
                        <th>Booking No.</th>
                        <th>Shipper</th>
                    </tr>
                    <tr>
                        <td>${job.booking_ref}</td>
                        <td>${job.client_name || 'N/A'}</td>
                    </tr>
                </table>

                <p class="section-title">Details of Container:</p>
                <table>
                    <tr>
                        <th class="center">S. No.</th>
                        <th class="center">Container Nos.</th>
                        <th class="center">Size</th>
                        <th class="center">Type</th>
                        <th class="center">Mfg.</th>
                        <th class="center">CSC</th>
                        <th class="center">Container Tare</th>
                        <th class="center">Payload (Kgs.)</th>
                    </tr>
                    <tr>
                        <td class="center">1</td>
                        <td class="center">-</td>
                        <td class="center">${job.container_type_code || '-'}</td>
                        <td class="center">${job.container_type_desc || '-'}</td>
                        <td class="center">-</td>
                        <td class="center">-</td>
                        <td class="center">-</td>
                        <td class="center">-</td>
                    </tr>
                </table>

                <!-- Inspection Checklist -->
                <br/>
                <table>
                    <tr>
                        <th class="center" style="width:8%;">S. No.</th>
                        <th class="center" style="width:35%;">Component</th>
                        <th class="center">Condition</th>
                    </tr>
                    <tr><td class="center">1</td><td class="center">Rear / Front End</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">2</td><td class="center">Right Panel</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">3</td><td class="center">Left Panel</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">4</td><td class="center">Front Panel</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">5</td><td class="center">Roof Panel</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">6</td><td class="center">Door with components</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">7</td><td class="center">Floor board</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">8</td><td class="center">Interior</td><td class="center">Satisfactory Condition</td></tr>
                    <tr><td class="center">9</td><td class="center">Exterior</td><td class="center">Normal</td></tr>
                    <tr><td class="center">10</td><td class="center">Light test</td><td class="center">Not carried out due to inspection at stack</td></tr>
                    <tr><td class="center">11</td><td class="center">Under structure</td><td class="center">Inspection not facilitated</td></tr>
                </table>

                <br/>
                <p><strong>Inspector:</strong> ${job.assigned_to_name || 'Not Assigned'}</p>
                <p><strong>Status:</strong> ${job.status.replace('_', ' ').toUpperCase()}</p>
                ${job.remarks ? '<p><strong>Remarks:</strong> ' + job.remarks + '</p>' : ''}
            </body></html>
        `;

        res.setHeader('Content-Type', 'application/msword');
        res.setHeader('Content-Disposition', `attachment; filename="Inspection_Report_${job.booking_ref}.doc"`);
        res.send(html);

    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;

