/**
 * Photos Routes
 * Handles photo upload, retrieval, and deletion
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { queryOne, queryAll, run, createAuditLog } = require('../database/db');
const { verifyToken, inspectorOrAdmin, adminOnly } = require('../middleware/auth');

// Configure upload directory
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Configure multer for file upload
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        // Use container number as subdirectory for archival
        // Container number comes from the inspection record
        const inspectionId = req.params.inspectionId;
        let subDir;
        try {
            const inspection = queryOne('SELECT container_number FROM inspections WHERE id = @id', { id: inspectionId });
            subDir = inspection ? inspection.container_number.replace(/[^a-zA-Z0-9]/g, '_') : 'unknown';
        } catch (e) {
            const date = new Date();
            subDir = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        }
        const fullPath = path.join(UPLOAD_DIR, subDir);

        if (!fs.existsSync(fullPath)) {
            fs.mkdirSync(fullPath, { recursive: true });
        }

        cb(null, fullPath);
    },
    filename: (req, file, cb) => {
        // Generate unique filename
        const uniqueId = uuidv4();
        const ext = path.extname(file.originalname) || '.jpg';
        cb(null, `${uniqueId}${ext}`);
    }
});

// File filter - only allow images
const fileFilter = (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

    if (allowedTypes.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Only JPEG, PNG, and WebP images are allowed'), false);
    }
};

const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB max
    }
});

/**
 * POST /api/photos/upload/:inspectionId
 * Upload photo for inspection (general or linked to damage)
 */
router.post('/upload/:inspectionId', verifyToken, inspectorOrAdmin, upload.single('photo'), async (req, res) => {
    try {
        const { inspectionId } = req.params;
        const { damage_id, latitude, longitude, container_number, captured_at } = req.body;

        // Verify inspection exists
        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id: inspectionId });

        if (!inspection) {
            // Delete uploaded file if inspection not found
            if (req.file) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No photo provided'
            });
        }

        // Get relative path for storage
        const relativePath = path.relative(UPLOAD_DIR, req.file.path);

        // Insert photo record
        const result = run(`
            INSERT INTO photos (
                inspection_id, damage_id, file_path, file_name, file_size, mime_type,
                latitude, longitude, container_number, captured_at, is_compressed
            ) VALUES (
                @inspection_id, @damage_id, @file_path, @file_name, @file_size, @mime_type,
                @latitude, @longitude, @container_number, @captured_at, @is_compressed
            )
        `, {
            inspection_id: inspectionId,
            damage_id: damage_id || null,
            file_path: relativePath,
            file_name: req.file.filename,
            file_size: req.file.size,
            mime_type: req.file.mimetype,
            latitude: latitude || null,
            longitude: longitude || null,
            container_number: container_number || inspection.container_number,
            captured_at: captured_at || new Date().toISOString(),
            is_compressed: 0
        });

        // Create audit log
        createAuditLog(
            req.user.id,
            'CREATE',
            'photos',
            result.lastInsertRowid,
            null,
            { inspection_id: inspectionId, file_name: req.file.filename },
            req.ip,
            req.headers['user-agent']
        );

        res.status(201).json({
            success: true,
            message: 'Photo uploaded successfully',
            photo: {
                id: result.lastInsertRowid,
                file_name: req.file.filename,
                file_path: relativePath
            }
        });

    } catch (error) {
        console.error('Photo upload error:', error);

        // Clean up uploaded file on error
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }

        res.status(500).json({
            success: false,
            message: 'Failed to upload photo',
            error: error.message
        });
    }
});

/**
 * POST /api/photos/upload-base64/:inspectionId
 * Upload photo as base64 (for camera capture)
 */
router.post('/upload-base64/:inspectionId', verifyToken, inspectorOrAdmin, async (req, res) => {
    try {
        const { inspectionId } = req.params;
        const { image_data, damage_id, latitude, longitude, container_number, captured_at } = req.body;

        // Verify inspection exists
        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id: inspectionId });

        if (!inspection) {
            return res.status(404).json({
                success: false,
                message: 'Inspection not found'
            });
        }

        if (!image_data) {
            return res.status(400).json({
                success: false,
                message: 'No image data provided'
            });
        }

        // Parse base64 data
        const matches = image_data.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/);

        if (!matches) {
            return res.status(400).json({
                success: false,
                message: 'Invalid image data format'
            });
        }

        const imageType = matches[1];
        const base64Data = matches[2];
        const buffer = Buffer.from(base64Data, 'base64');

        // Use container number as subdirectory for archival
        const containerNum = inspection.container_number.replace(/[^a-zA-Z0-9]/g, '_');
        const fullPath = path.join(UPLOAD_DIR, containerNum);

        if (!fs.existsSync(fullPath)) {
            fs.mkdirSync(fullPath, { recursive: true });
        }

        // Generate filename and save
        const uniqueId = uuidv4();
        const filename = `${uniqueId}.${imageType === 'jpeg' ? 'jpg' : imageType}`;
        const filePath = path.join(fullPath, filename);

        fs.writeFileSync(filePath, buffer);

        // Get relative path for storage
        const relativePath = path.join(containerNum, filename);

        // Insert photo record
        const result = run(`
            INSERT INTO photos (
                inspection_id, damage_id, file_path, file_name, file_size, mime_type,
                latitude, longitude, container_number, captured_at, is_compressed
            ) VALUES (
                @inspection_id, @damage_id, @file_path, @file_name, @file_size, @mime_type,
                @latitude, @longitude, @container_number, @captured_at, @is_compressed
            )
        `, {
            inspection_id: inspectionId,
            damage_id: damage_id || null,
            file_path: relativePath,
            file_name: filename,
            file_size: buffer.length,
            mime_type: `image/${imageType}`,
            latitude: latitude || null,
            longitude: longitude || null,
            container_number: container_number || inspection.container_number,
            captured_at: captured_at || new Date().toISOString(),
            is_compressed: 0
        });

        res.status(201).json({
            success: true,
            message: 'Photo uploaded successfully',
            photo: {
                id: result.lastInsertRowid,
                file_name: filename,
                file_path: relativePath
            }
        });

    } catch (error) {
        console.error('Base64 photo upload error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to upload photo',
            error: error.message
        });
    }
});

/**
 * GET /api/photos/:id
 * Get photo by ID
 */
router.get('/:id', verifyToken, (req, res) => {
    try {
        const { id } = req.params;

        const photo = queryOne('SELECT * FROM photos WHERE id = @id', { id });

        if (!photo) {
            return res.status(404).json({
                success: false,
                message: 'Photo not found'
            });
        }

        res.json({
            success: true,
            photo
        });

    } catch (error) {
        console.error('Get photo error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get photo',
            error: error.message
        });
    }
});

/**
 * GET /api/photos/file/:id
 * Serve photo file
 */
router.get('/file/:id', (req, res) => {
    try {
        const { id } = req.params;

        const photo = queryOne('SELECT * FROM photos WHERE id = @id', { id });

        if (!photo) {
            return res.status(404).json({
                success: false,
                message: 'Photo not found'
            });
        }

        const filePath = path.join(UPLOAD_DIR, photo.file_path);

        if (!fs.existsSync(filePath)) {
            return res.status(404).json({
                success: false,
                message: 'Photo file not found'
            });
        }

        res.sendFile(filePath);

    } catch (error) {
        console.error('Serve photo error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to serve photo',
            error: error.message
        });
    }
});

/**
 * GET /api/photos/inspection/:inspectionId
 * Get all photos for an inspection
 */
router.get('/inspection/:inspectionId', verifyToken, (req, res) => {
    try {
        const { inspectionId } = req.params;

        const photos = queryAll(`
            SELECT p.*, d.severity as damage_severity, dl.name as damage_location
            FROM photos p
            LEFT JOIN damages d ON p.damage_id = d.id
            LEFT JOIN damage_locations dl ON d.damage_location_id = dl.id
            WHERE p.inspection_id = @inspectionId
            ORDER BY p.captured_at
        `, { inspectionId });

        res.json({
            success: true,
            photos
        });

    } catch (error) {
        console.error('Get inspection photos error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get photos',
            error: error.message
        });
    }
});

/**
 * DELETE /api/photos/:id
 * Delete photo
 */
router.delete('/:id', verifyToken, inspectorOrAdmin, (req, res) => {
    try {
        const { id } = req.params;

        const photo = queryOne('SELECT * FROM photos WHERE id = @id', { id });

        if (!photo) {
            return res.status(404).json({
                success: false,
                message: 'Photo not found'
            });
        }

        // Check inspection status
        const inspection = queryOne('SELECT * FROM inspections WHERE id = @id', { id: photo.inspection_id });

        if (inspection && inspection.status === 'approved' && req.user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                message: 'Cannot delete photo from approved inspection'
            });
        }

        // Delete file from disk
        const filePath = path.join(UPLOAD_DIR, photo.file_path);
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }

        // Delete database record
        run('DELETE FROM photos WHERE id = @id', { id });

        // Create audit log
        createAuditLog(
            req.user.id,
            'DELETE',
            'photos',
            parseInt(id),
            photo,
            null,
            req.ip,
            req.headers['user-agent']
        );

        res.json({
            success: true,
            message: 'Photo deleted successfully'
        });

    } catch (error) {
        console.error('Delete photo error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete photo',
            error: error.message
        });
    }
});

module.exports = router;
