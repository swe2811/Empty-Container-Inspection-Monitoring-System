/**
 * Reports Routes
 * Handles report generation (PDF, Excel) and statistics
 */

const express = require('express');
const router = express.Router();
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const path = require('path');
const fs = require('fs');
const { queryOne, queryAll, run } = require('../database/db');
const { verifyToken, allRoles, adminOnly } = require('../middleware/auth');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

/**
 * GET /api/reports/stats
 * Get dashboard statistics
 */
router.get('/stats', verifyToken, allRoles, (req, res) => {
    try {
        const { from_date, to_date } = req.query;

        // Build date filter
        let dateFilter = '';
        const params = {};

        if (from_date) {
            dateFilter += ' AND DATE(inspection_date) >= @from_date';
            params.from_date = from_date;
        }
        if (to_date) {
            dateFilter += ' AND DATE(inspection_date) <= @to_date';
            params.to_date = to_date;
        }

        // Total inspections by status
        const statusCounts = queryAll(`
            SELECT 
                status,
                COUNT(*) as count
            FROM inspections
            WHERE 1=1 ${dateFilter}
            GROUP BY status
        `, params);

        // Today's inspections
        const todayCount = queryOne(`
            SELECT COUNT(*) as count
            FROM inspections
            WHERE DATE(inspection_date) = DATE('now')
        `);

        // This week's inspections
        const weekCount = queryOne(`
            SELECT COUNT(*) as count
            FROM inspections
            WHERE DATE(inspection_date) >= DATE('now', '-7 days')
        `);

        // Inspector productivity
        const inspectorStats = queryAll(`
            SELECT 
                u.id,
                u.full_name,
                COUNT(i.id) as total_inspections,
                SUM(CASE WHEN i.status = 'approved' THEN 1 ELSE 0 END) as approved,
                SUM(CASE WHEN i.status = 'pending' THEN 1 ELSE 0 END) as pending,
                SUM(CASE WHEN i.status = 'rejected' THEN 1 ELSE 0 END) as rejected
            FROM users u
            LEFT JOIN inspections i ON u.id = i.inspector_id ${dateFilter.replace(/AND/g, 'AND')}
            WHERE u.role = 'inspector'
            GROUP BY u.id
            ORDER BY total_inspections DESC
        `, params);

        // Damage type distribution
        const damageStats = queryAll(`
            SELECT 
                dt.name as damage_type,
                COUNT(*) as count
            FROM damages d
            JOIN damage_types dt ON d.damage_type_id = dt.id
            JOIN inspections i ON d.inspection_id = i.id
            WHERE 1=1 ${dateFilter.replace(/inspection_date/g, 'i.inspection_date')}
            GROUP BY dt.id
            ORDER BY count DESC
        `, params);

        // Shipping line distribution
        const shippingLineStats = queryAll(`
            SELECT 
                sl.name as shipping_line,
                COUNT(*) as count
            FROM inspections i
            JOIN shipping_lines sl ON i.shipping_line_id = sl.id
            WHERE 1=1 ${dateFilter}
            GROUP BY sl.id
            ORDER BY count DESC
            LIMIT 10
        `, params);

        // Recent inspections
        const recentInspections = queryAll(`
            SELECT 
                i.*,
                u.full_name as inspector_name,
                ct.code as container_type
            FROM inspections i
            LEFT JOIN users u ON i.inspector_id = u.id
            LEFT JOIN container_types ct ON i.container_type_id = ct.id
            ORDER BY i.created_at DESC
            LIMIT 10
        `);

        res.json({
            success: true,
            stats: {
                statusCounts: statusCounts.reduce((acc, item) => {
                    acc[item.status] = item.count;
                    return acc;
                }, { pending: 0, approved: 0, rejected: 0, draft: 0 }),
                todayCount: todayCount.count,
                weekCount: weekCount.count,
                inspectorStats,
                damageStats,
                shippingLineStats,
                recentInspections
            }
        });

    } catch (error) {
        console.error('Get stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get statistics',
            error: error.message
        });
    }
});

/**
 * GET /api/reports/eir/:inspectionId
 * Generate Empty Inspection Report (EIR) as PDF
 */
router.get('/eir/:inspectionId', verifyToken, allRoles, async (req, res) => {
    try {
        const { inspectionId } = req.params;

        // Get inspection details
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
        `, { id: inspectionId });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        // Get damages
        const damages = queryAll(`
            SELECT 
                d.*,
                dl.name as location_name,
                dt.name as type_name
            FROM damages d
            LEFT JOIN damage_locations dl ON d.damage_location_id = dl.id
            LEFT JOIN damage_types dt ON d.damage_type_id = dt.id
            WHERE d.inspection_id = @id
        `, { id: inspectionId });

        // Get photos
        const photos = queryAll(`
            SELECT * FROM photos WHERE inspection_id = @id
        `, { id: inspectionId });

        // Create PDF
        const doc = new PDFDocument({ margin: 50 });

        // Set response headers
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=EIR_${inspection.container_number}.pdf`);

        // Pipe PDF to response
        doc.pipe(res);

        // Header
        doc.fontSize(20).text('EMPTY CONTAINER INSPECTION REPORT', { align: 'center' });
        doc.moveDown();
        doc.fontSize(12).text(`Report Generated: ${new Date().toLocaleString()}`, { align: 'center' });
        doc.moveDown(2);

        // Container Information
        doc.fontSize(14).fillColor('#333').text('Container Information', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(11).fillColor('#000');

        const containerInfo = [
            ['Container Number:', inspection.container_number],
            ['Booking Ref:', inspection.booking_ref_number || 'N/A'],
            ['Client Name:', inspection.client_name || 'N/A'],
            ['Container Type:', `${inspection.container_type_code || 'N/A'} - ${inspection.container_type_desc || ''}`],
            ['Shipping Line:', inspection.shipping_line_name || 'N/A'],
            ['Yard/Depot:', inspection.yard_name || 'N/A'],
            ['Inspection Date:', new Date(inspection.inspection_date).toLocaleString()],
            ['Inspector:', inspection.inspector_name || 'N/A'],
            ['Status:', inspection.status.toUpperCase()]
        ];

        containerInfo.forEach(([label, value]) => {
            doc.text(`${label} ${value}`);
        });

        doc.moveDown(2);

        // Damage Details
        doc.fontSize(14).fillColor('#333').text('Damage Report', { underline: true });
        doc.moveDown(0.5);

        if (damages.length === 0) {
            doc.fontSize(11).fillColor('#000').text('No damages reported - Container in good condition');
        } else {
            damages.forEach((damage, index) => {
                doc.fontSize(11).fillColor('#000');
                doc.text(`${index + 1}. ${damage.location_name} - ${damage.type_name}`);
                doc.text(`   Severity: ${damage.severity.toUpperCase()}`);
                if (damage.remarks) {
                    doc.text(`   Remarks: ${damage.remarks}`);
                }
                doc.moveDown(0.5);
            });
        }

        doc.moveDown(2);

        // GPS Location
        if (inspection.latitude && inspection.longitude) {
            doc.fontSize(14).fillColor('#333').text('Location', { underline: true });
            doc.moveDown(0.5);
            doc.fontSize(11).fillColor('#000');
            doc.text(`GPS Coordinates: ${inspection.latitude}, ${inspection.longitude}`);
            doc.moveDown(2);
        }

        // Approval Information
        if (inspection.status === 'approved' || inspection.status === 'rejected') {
            doc.fontSize(14).fillColor('#333').text('Approval Details', { underline: true });
            doc.moveDown(0.5);
            doc.fontSize(11).fillColor('#000');
            doc.text(`Status: ${inspection.status.toUpperCase()}`);
            doc.text(`Reviewed By: ${inspection.approved_by_name || 'N/A'}`);
            doc.text(`Review Date: ${inspection.approved_at ? new Date(inspection.approved_at).toLocaleString() : 'N/A'}`);
            if (inspection.approval_remarks) {
                doc.text(`Remarks: ${inspection.approval_remarks}`);
            }
        }

        // Footer
        doc.moveDown(3);
        doc.fontSize(9).fillColor('#666');
        doc.text('This is an electronically generated report.', { align: 'center' });
        doc.text(`Photos attached: ${photos.length}`, { align: 'center' });

        // Finalize PDF
        doc.end();

    } catch (error) {
        console.error('Generate EIR error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to generate report',
            error: error.message
        });
    }
});

/**
 * GET /api/reports/excel
 * Export inspections to Excel
 */
router.get('/excel', verifyToken, allRoles, async (req, res) => {
    try {
        const { from_date, to_date, status, shipping_line_id } = req.query;

        // Build query
        let sql = `
            SELECT 
                i.*,
                u.full_name as inspector_name,
                ct.code as container_type,
                sl.name as shipping_line,
                y.name as yard,
                (SELECT COUNT(*) FROM damages WHERE inspection_id = i.id) as damage_count
            FROM inspections i
            LEFT JOIN users u ON i.inspector_id = u.id
            LEFT JOIN container_types ct ON i.container_type_id = ct.id
            LEFT JOIN shipping_lines sl ON i.shipping_line_id = sl.id
            LEFT JOIN yards y ON i.yard_id = y.id
            WHERE 1=1
        `;

        const params = {};

        if (from_date) {
            sql += ' AND DATE(i.inspection_date) >= @from_date';
            params.from_date = from_date;
        }
        if (to_date) {
            sql += ' AND DATE(i.inspection_date) <= @to_date';
            params.to_date = to_date;
        }
        if (status) {
            sql += ' AND i.status = @status';
            params.status = status;
        }
        if (shipping_line_id) {
            sql += ' AND i.shipping_line_id = @shipping_line_id';
            params.shipping_line_id = shipping_line_id;
        }

        sql += ' ORDER BY i.inspection_date DESC';

        const inspections = queryAll(sql, params);

        // Create workbook
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'Container Inspection System';
        workbook.created = new Date();

        // Add worksheet
        const worksheet = workbook.addWorksheet('Inspections');

        // Define columns
        worksheet.columns = [
            { header: 'ID', key: 'id', width: 8 },
            { header: 'Container Number', key: 'container_number', width: 18 },
            { header: 'Booking Ref', key: 'booking_ref_number', width: 16 },
            { header: 'Client Name', key: 'client_name', width: 20 },
            { header: 'Container Type', key: 'container_type', width: 12 },
            { header: 'Shipping Line', key: 'shipping_line', width: 25 },
            { header: 'Yard', key: 'yard', width: 20 },
            { header: 'Inspector', key: 'inspector_name', width: 20 },
            { header: 'Inspection Date', key: 'inspection_date', width: 18 },
            { header: 'Status', key: 'status', width: 12 },
            { header: 'Damage Count', key: 'damage_count', width: 14 },
            { header: 'Latitude', key: 'latitude', width: 12 },
            { header: 'Longitude', key: 'longitude', width: 12 }
        ];

        // Style header row
        worksheet.getRow(1).font = { bold: true };
        worksheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: '4472C4' }
        };
        worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFF' } };

        // Add data
        inspections.forEach(inspection => {
            worksheet.addRow({
                id: inspection.id,
                container_number: inspection.container_number,
                booking_ref_number: inspection.booking_ref_number || '',
                client_name: inspection.client_name || '',
                container_type: inspection.container_type || 'N/A',
                shipping_line: inspection.shipping_line || 'N/A',
                yard: inspection.yard || 'N/A',
                inspector_name: inspection.inspector_name || 'N/A',
                inspection_date: new Date(inspection.inspection_date).toLocaleString(),
                status: inspection.status.toUpperCase(),
                damage_count: inspection.damage_count,
                latitude: inspection.latitude || '',
                longitude: inspection.longitude || ''
            });
        });

        // Set response headers
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=Inspections_${new Date().toISOString().split('T')[0]}.xlsx`);

        // Write to response
        await workbook.xlsx.write(res);
        res.end();

    } catch (error) {
        console.error('Generate Excel error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to generate Excel report',
            error: error.message
        });
    }
});

/**
 * GET /api/reports/audit-log
 * Get audit log (Admin only)
 */
router.get('/audit-log', verifyToken, adminOnly, (req, res) => {
    try {
        const { from_date, to_date, user_id, action, table_name, limit = 100 } = req.query;

        let sql = `
            SELECT 
                al.*,
                u.full_name as user_name
            FROM audit_log al
            LEFT JOIN users u ON al.user_id = u.id
            WHERE 1=1
        `;

        const params = { limit: parseInt(limit) };

        if (from_date) {
            sql += ' AND DATE(al.created_at) >= @from_date';
            params.from_date = from_date;
        }
        if (to_date) {
            sql += ' AND DATE(al.created_at) <= @to_date';
            params.to_date = to_date;
        }
        if (user_id) {
            sql += ' AND al.user_id = @user_id';
            params.user_id = user_id;
        }
        if (action) {
            sql += ' AND al.action = @action';
            params.action = action;
        }
        if (table_name) {
            sql += ' AND al.table_name = @table_name';
            params.table_name = table_name;
        }

        sql += ' ORDER BY al.created_at DESC LIMIT @limit';

        const logs = queryAll(sql, params);

        res.json({
            success: true,
            auditLog: logs
        });

    } catch (error) {
        console.error('Get audit log error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get audit log',
            error: error.message
        });
    }
});

/**
 * GET /api/reports/word/:inspectionId
 * Generate Inspection Report as Word document
 */
router.get('/word/:inspectionId', verifyToken, allRoles, async (req, res) => {
    try {
        const { inspectionId } = req.params;

        const inspection = queryOne(`
            SELECT i.*, u.full_name as inspector_name, u.email as inspector_email,
                ct.code as container_type_code, ct.description as container_type_desc,
                sl.code as shipping_line_code, sl.name as shipping_line_name,
                y.name as yard_name, y.location as yard_location,
                approver.full_name as approved_by_name
            FROM inspections i
            LEFT JOIN users u ON i.inspector_id = u.id
            LEFT JOIN container_types ct ON i.container_type_id = ct.id
            LEFT JOIN shipping_lines sl ON i.shipping_line_id = sl.id
            LEFT JOIN yards y ON i.yard_id = y.id
            LEFT JOIN users approver ON i.approved_by = approver.id
            WHERE i.id = @id
        `, { id: inspectionId });

        if (!inspection) {
            return res.status(404).json({ success: false, message: 'Inspection not found' });
        }

        const damages = queryAll(`
            SELECT d.*, dl.name as location_name, dt.name as type_name
            FROM damages d
            LEFT JOIN damage_locations dl ON d.damage_location_id = dl.id
            LEFT JOIN damage_types dt ON d.damage_type_id = dt.id
            WHERE d.inspection_id = @id
        `, { id: inspectionId });

        // Build Word document as HTML (simpler approach that works without docx package)
        const htmlContent = `
<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<style>
body { font-family: Arial, sans-serif; margin: 40px; }
h1 { text-align: center; color: #333; border-bottom: 2px solid #4472C4; padding-bottom: 10px; }
table { width: 100%; border-collapse: collapse; margin-top: 20px; }
th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
th { background-color: #4472C4; color: white; }
.section-title { color: #4472C4; font-size: 16px; margin-top: 30px; border-bottom: 1px solid #4472C4; }
.status { font-weight: bold; text-transform: uppercase; }
.status-approved { color: #28a745; }
.status-pending { color: #ffc107; }
.status-rejected { color: #dc3545; }
</style></head><body>
<h1>EMPTY CONTAINER INSPECTION REPORT</h1>
<p style="text-align:center;color:#666;">Report Generated: ${new Date().toLocaleString()}</p>

<h2 class="section-title">Container Information</h2>
<table>
<tr><th width="30%">Field</th><th>Value</th></tr>
<tr><td>Container Number</td><td>${inspection.container_number}</td></tr>
<tr><td>Booking Reference</td><td>${inspection.booking_ref_number || 'N/A'}</td></tr>
<tr><td>Client Name</td><td>${inspection.client_name || 'N/A'}</td></tr>
<tr><td>Container Type</td><td>${inspection.container_type_code || 'N/A'} - ${inspection.container_type_desc || ''}</td></tr>
<tr><td>Shipping Line</td><td>${inspection.shipping_line_name || 'N/A'}</td></tr>
<tr><td>Yard/Depot</td><td>${inspection.yard_name || 'N/A'}</td></tr>
<tr><td>Inspection Date</td><td>${new Date(inspection.inspection_date).toLocaleString()}</td></tr>
<tr><td>Inspector</td><td>${inspection.inspector_name || 'N/A'}</td></tr>
<tr><td>Status</td><td class="status status-${inspection.status}">${inspection.status.toUpperCase()}</td></tr>
</table>

<h2 class="section-title">Damage Report</h2>
${damages.length === 0 ? '<p>No damages reported - Container in good condition</p>' :
                `<table>
<tr><th>#</th><th>Location</th><th>Type</th><th>Severity</th><th>Remarks</th></tr>
${damages.map((d, i) => `<tr><td>${i + 1}</td><td>${d.location_name}</td><td>${d.type_name}</td><td>${d.severity.toUpperCase()}</td><td>${d.remarks || '-'}</td></tr>`).join('')}
</table>`}

${inspection.latitude && inspection.longitude ? `
<h2 class="section-title">Location</h2>
<p>GPS Coordinates: ${inspection.latitude}, ${inspection.longitude}</p>` : ''}

${inspection.status === 'approved' || inspection.status === 'rejected' ? `
<h2 class="section-title">Approval Details</h2>
<table>
<tr><td>Status</td><td>${inspection.status.toUpperCase()}</td></tr>
<tr><td>Reviewed By</td><td>${inspection.approved_by_name || 'N/A'}</td></tr>
<tr><td>Review Date</td><td>${inspection.approved_at ? new Date(inspection.approved_at).toLocaleString() : 'N/A'}</td></tr>
${inspection.approval_remarks ? `<tr><td>Remarks</td><td>${inspection.approval_remarks}</td></tr>` : ''}
</table>` : ''}

<hr style="margin-top:40px;">
<p style="text-align:center;color:#999;font-size:12px;">This is an electronically generated report.</p>
</body></html>`;

        // Send as downloadable Word document (HTML format opens in Word)
        res.setHeader('Content-Type', 'application/vnd.ms-word');
        res.setHeader('Content-Disposition', `attachment; filename=EIR_${inspection.container_number}.doc`);
        res.send(htmlContent);

    } catch (error) {
        console.error('Generate Word error:', error);
        res.status(500).json({ success: false, message: 'Failed to generate Word report', error: error.message });
    }
});

module.exports = router;
