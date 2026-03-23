/**
 * Empty Container Inspection System - Main Application JavaScript
 * Handles authentication, API calls, and common utilities
 */

// =============================================================================
// CONFIGURATION
// =============================================================================

const API_BASE_URL = window.location.origin;
const TOKEN_KEY = 'token';
const USER_KEY = 'user';

// =============================================================================
// AUTHENTICATION UTILITIES
// =============================================================================

/**
 * Get the stored authentication token
 * @returns {string|null} JWT token
 */
function getToken() {
    return localStorage.getItem(TOKEN_KEY);
}

/**
 * Get the stored user object
 * @returns {object|null} User object
 */
function getUser() {
    const userStr = localStorage.getItem(USER_KEY);
    return userStr ? JSON.parse(userStr) : null;
}

/**
 * Check if user is authenticated
 * @returns {boolean}
 */
function isAuthenticated() {
    return !!getToken();
}

/**
 * Logout the current user
 */
function logout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    window.location.href = '/';
}

/**
 * Check authentication and redirect if not logged in
 */
function requireAuth() {
    if (!isAuthenticated()) {
        window.location.href = '/';
        return false;
    }
    return true;
}

/**
 * Check if user has required role
 * @param {string[]} allowedRoles - Array of allowed roles
 * @returns {boolean}
 */
function hasRole(allowedRoles) {
    const user = getUser();
    return user && allowedRoles.includes(user.role);
}

// =============================================================================
// API UTILITIES
// =============================================================================

/**
 * Make an authenticated API request
 * @param {string} endpoint - API endpoint
 * @param {object} options - Fetch options
 * @returns {Promise<object>} Response data
 */
async function apiRequest(endpoint, options = {}) {
    const token = getToken();

    const defaultHeaders = {
        'Content-Type': 'application/json'
    };

    if (token) {
        defaultHeaders['Authorization'] = `Bearer ${token}`;
    }

    const config = {
        ...options,
        headers: {
            ...defaultHeaders,
            ...options.headers
        }
    };

    try {
        const response = await fetch(`${API_BASE_URL}${endpoint}`, config);

        // Handle 401 Unauthorized
        if (response.status === 401) {
            logout();
            throw new Error('Session expired. Please login again.');
        }

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Request failed');
        }

        return data;
    } catch (error) {
        console.error('API Error:', error);
        throw error;
    }
}

/**
 * Upload file via API
 * @param {string} endpoint - API endpoint
 * @param {FormData} formData - Form data with file
 * @returns {Promise<object>} Response data
 */
async function uploadFile(endpoint, formData) {
    const token = getToken();

    const config = {
        method: 'POST',
        body: formData
    };

    if (token) {
        config.headers = {
            'Authorization': `Bearer ${token}`
        };
    }

    try {
        const response = await fetch(`${API_BASE_URL}${endpoint}`, config);
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Upload failed');
        }

        return data;
    } catch (error) {
        console.error('Upload Error:', error);
        throw error;
    }
}

// =============================================================================
// UI UTILITIES
// =============================================================================

/**
 * Show loading overlay
 */
function showLoading() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.classList.remove('d-none');
    }
}

/**
 * Hide loading overlay
 */
function hideLoading() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.classList.add('d-none');
    }
}

/**
 * Show toast notification
 * @param {string} message - Toast message
 * @param {string} type - Toast type (success, error, warning, info)
 */
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast alert alert-${type === 'error' ? 'danger' : type}`;
    toast.innerHTML = `
        <span>${message}</span>
        <button class="btn btn-sm" onclick="this.parentElement.remove()" style="margin-left: auto; padding: 0;">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
        </button>
    `;

    container.appendChild(toast);

    // Trigger animation
    setTimeout(() => toast.classList.add('show'), 10);

    // Auto-remove after 5 seconds
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 5000);
}

/**
 * Format date for display
 * @param {string} dateStr - Date string
 * @returns {string} Formatted date
 */
function formatDate(dateStr) {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

/**
 * Format date for input fields
 * @param {string} dateStr - Date string
 * @returns {string} YYYY-MM-DD format
 */
function formatDateForInput(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    return date.toISOString().split('T')[0];
}

/**
 * Get status badge HTML
 * @param {string} status - Status value
 * @returns {string} Badge HTML
 */
function getStatusBadge(status) {
    const badges = {
        'pending': '<span class="badge badge-warning">Pending</span>',
        'approved': '<span class="badge badge-success">Approved</span>',
        'rejected': '<span class="badge badge-danger">Rejected</span>',
        'draft': '<span class="badge badge-secondary">Draft</span>'
    };
    return badges[status] || `<span class="badge badge-secondary">${status}</span>`;
}

/**
 * Get severity badge HTML
 * @param {string} severity - Severity value
 * @returns {string} Badge HTML
 */
function getSeverityBadge(severity) {
    const badges = {
        'minor': '<span class="badge badge-warning">Minor</span>',
        'major': '<span class="badge badge-danger">Major</span>'
    };
    return badges[severity] || `<span class="badge badge-secondary">${severity}</span>`;
}

// =============================================================================
// NAVIGATION UTILITIES
// =============================================================================

/**
 * Initialize navigation with user info
 */
function initNavigation() {
    const user = getUser();
    if (!user) return;

    // Set user name in navigation
    const userNameEl = document.getElementById('userName');
    if (userNameEl) {
        userNameEl.textContent = user.full_name;
    }

    // Set user avatar
    const userAvatarEl = document.getElementById('userAvatar');
    if (userAvatarEl) {
        userAvatarEl.textContent = user.full_name.charAt(0).toUpperCase();
    }

    // Set user role
    const userRoleEl = document.getElementById('userRole');
    if (userRoleEl) {
        userRoleEl.textContent = user.role.replace('_', ' ').toUpperCase();
    }

    // Hide admin-only elements for non-admins
    if (user.role !== 'admin') {
        document.querySelectorAll('.admin-only').forEach(el => {
            el.style.display = 'none';
        });
    }

    // Hide inspector-only elements for non-inspectors
    if (user.role !== 'inspector' && user.role !== 'admin') {
        document.querySelectorAll('.inspector-only').forEach(el => {
            el.style.display = 'none';
        });
    }

    // Set active navigation link
    const currentPath = window.location.pathname;
    document.querySelectorAll('.nav-link').forEach(link => {
        if (link.getAttribute('href') === currentPath) {
            link.classList.add('active');
        }
    });
}

/**
 * Initialize mobile menu toggle
 */
function initMobileMenu() {
    const toggle = document.querySelector('.mobile-menu-toggle');
    const nav = document.querySelector('.navbar-nav');

    if (toggle && nav) {
        toggle.addEventListener('click', () => {
            nav.classList.toggle('active');
        });
    }
}

// =============================================================================
// GEOLOCATION UTILITIES
// =============================================================================

/**
 * Get current GPS position
 * @returns {Promise<{latitude: number, longitude: number}>}
 */
function getCurrentPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('Geolocation is not supported'));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                resolve({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude
                });
            },
            (error) => {
                console.error('Geolocation error:', error);
                reject(error);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 0
            }
        );
    });
}

// =============================================================================
// OFFLINE STORAGE (IndexedDB) WITH CONFLICT RESOLUTION
// =============================================================================

const DB_NAME = 'ContainerInspectionDB';
const DB_VERSION = 2; // Upgraded for conflict resolution support

let db = null;
let syncInProgress = false;

/**
 * Sync status constants
 */
const SYNC_STATUS = {
    PENDING: 'pending',
    SYNCING: 'syncing',
    SYNCED: 'synced',
    CONFLICT: 'conflict',
    FAILED: 'failed'
};

/**
 * Open IndexedDB database
 * @returns {Promise<IDBDatabase>}
 */
function openDatabase() {
    return new Promise((resolve, reject) => {
        if (db) {
            resolve(db);
            return;
        }

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = () => reject(request.error);

        request.onsuccess = () => {
            db = request.result;
            resolve(db);
        };

        request.onupgradeneeded = (event) => {
            const database = event.target.result;

            // Create object stores with enhanced schema
            if (!database.objectStoreNames.contains('pendingInspections')) {
                const inspStore = database.createObjectStore('pendingInspections', { keyPath: 'localId', autoIncrement: true });
                inspStore.createIndex('syncStatus', 'syncStatus', { unique: false });
                inspStore.createIndex('containerNumber', 'data.container_number', { unique: false });
            }

            if (!database.objectStoreNames.contains('pendingPhotos')) {
                const photoStore = database.createObjectStore('pendingPhotos', { keyPath: 'localId', autoIncrement: true });
                photoStore.createIndex('inspectionLocalId', 'inspectionLocalId', { unique: false });
            }

            if (!database.objectStoreNames.contains('pendingDamages')) {
                const damageStore = database.createObjectStore('pendingDamages', { keyPath: 'localId', autoIncrement: true });
                damageStore.createIndex('inspectionLocalId', 'inspectionLocalId', { unique: false });
            }

            if (!database.objectStoreNames.contains('referenceData')) {
                database.createObjectStore('referenceData', { keyPath: 'type' });
            }

            if (!database.objectStoreNames.contains('syncLog')) {
                const syncLogStore = database.createObjectStore('syncLog', { keyPath: 'id', autoIncrement: true });
                syncLogStore.createIndex('timestamp', 'timestamp', { unique: false });
            }
        };
    });
}

/**
 * Save inspection to local database for offline use
 * @param {object} inspectionData - Inspection data
 * @param {array} damages - Damages array
 * @param {array} photos - Photos array
 * @returns {Promise<number>} Local ID
 */
async function saveInspectionOffline(inspectionData, damages = [], photos = []) {
    const database = await openDatabase();

    const offlineRecord = {
        data: inspectionData,
        damages: damages,
        photos: photos,
        syncStatus: SYNC_STATUS.PENDING,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        retryCount: 0,
        userId: getUser()?.id
    };

    return new Promise((resolve, reject) => {
        const transaction = database.transaction('pendingInspections', 'readwrite');
        const store = transaction.objectStore('pendingInspections');
        const request = store.add(offlineRecord);

        request.onsuccess = () => {
            logSyncEvent('SAVE_OFFLINE', { localId: request.result, containerNumber: inspectionData.container_number });
            resolve(request.result);
        };
        request.onerror = () => reject(request.error);
    });
}

/**
 * Update an existing offline record
 * @param {number} localId - Local record ID
 * @param {object} updates - Updates to apply
 */
async function updateOfflineRecord(localId, updates) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction('pendingInspections', 'readwrite');
        const store = transaction.objectStore('pendingInspections');
        const getRequest = store.get(localId);

        getRequest.onsuccess = () => {
            const record = getRequest.result;
            if (!record) {
                reject(new Error('Record not found'));
                return;
            }

            const updatedRecord = {
                ...record,
                ...updates,
                updatedAt: new Date().toISOString()
            };

            const putRequest = store.put(updatedRecord);
            putRequest.onsuccess = () => resolve(updatedRecord);
            putRequest.onerror = () => reject(putRequest.error);
        };
        getRequest.onerror = () => reject(getRequest.error);
    });
}

/**
 * Get all pending inspections from local database
 * @returns {Promise<object[]>}
 */
async function getPendingInspections() {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction('pendingInspections', 'readonly');
        const store = transaction.objectStore('pendingInspections');
        const index = store.index('syncStatus');
        const request = index.getAll(IDBKeyRange.only(SYNC_STATUS.PENDING));

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Get conflicted inspections that need user resolution
 * @returns {Promise<object[]>}
 */
async function getConflictedInspections() {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction('pendingInspections', 'readonly');
        const store = transaction.objectStore('pendingInspections');
        const index = store.index('syncStatus');
        const request = index.getAll(IDBKeyRange.only(SYNC_STATUS.CONFLICT));

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Save data to IndexedDB
 * @param {string} storeName - Object store name
 * @param {object} data - Data to save
 * @returns {Promise<number>} Inserted ID
 */
async function saveToLocalDB(storeName, data) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.add(data);

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Get all data from IndexedDB store
 * @param {string} storeName - Object store name
 * @returns {Promise<object[]>}
 */
async function getAllFromLocalDB(storeName) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.getAll();

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Delete data from IndexedDB
 * @param {string} storeName - Object store name
 * @param {number} id - Record ID
 * @returns {Promise<void>}
 */
async function deleteFromLocalDB(storeName, id) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.delete(id);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

/**
 * Log sync events for debugging and audit
 * @param {string} action - Action type
 * @param {object} details - Event details
 */
async function logSyncEvent(action, details) {
    try {
        const database = await openDatabase();
        const transaction = database.transaction('syncLog', 'readwrite');
        const store = transaction.objectStore('syncLog');

        store.add({
            action,
            details,
            timestamp: new Date().toISOString(),
            online: navigator.onLine
        });
    } catch (e) {
        console.warn('Failed to log sync event:', e);
    }
}

/**
 * Check if online
 * @returns {boolean}
 */
function isOnline() {
    return navigator.onLine;
}

/**
 * Check for conflicts with server data
 * @param {object} localRecord - Local inspection record
 * @returns {Promise<{hasConflict: boolean, serverData: object|null}>}
 */
async function checkForConflict(localRecord) {
    try {
        // Check if container was already inspected today by same inspector
        const containerNumber = localRecord.data.container_number;
        const response = await apiRequest(`/api/inspections?container_number=${containerNumber}`);

        if (response.success && response.inspections.length > 0) {
            // Check for inspections on the same day
            const localDate = new Date(localRecord.createdAt).toDateString();

            for (const serverInspection of response.inspections) {
                const serverDate = new Date(serverInspection.inspection_date).toDateString();

                if (localDate === serverDate) {
                    return {
                        hasConflict: true,
                        serverData: serverInspection,
                        conflictType: 'DUPLICATE_CONTAINER_SAME_DAY'
                    };
                }
            }
        }

        return { hasConflict: false, serverData: null };
    } catch (error) {
        console.warn('Conflict check failed:', error);
        return { hasConflict: false, serverData: null };
    }
}

/**
 * Resolve conflict - options: 'keep_local', 'keep_server', 'keep_both'
 * @param {number} localId - Local record ID
 * @param {string} resolution - Resolution strategy
 */
async function resolveConflict(localId, resolution) {
    const database = await openDatabase();

    return new Promise(async (resolve, reject) => {
        try {
            const transaction = database.transaction('pendingInspections', 'readwrite');
            const store = transaction.objectStore('pendingInspections');
            const getRequest = store.get(localId);

            getRequest.onsuccess = async () => {
                const record = getRequest.result;
                if (!record) {
                    reject(new Error('Record not found'));
                    return;
                }

                logSyncEvent('CONFLICT_RESOLUTION', { localId, resolution });

                switch (resolution) {
                    case 'keep_local':
                        // Mark for sync, will overwrite server
                        record.syncStatus = SYNC_STATUS.PENDING;
                        record.conflictResolved = true;
                        record.resolution = resolution;
                        store.put(record);
                        showToast('Conflict resolved - keeping local version', 'success');
                        break;

                    case 'keep_server':
                        // Delete local record
                        store.delete(localId);
                        showToast('Conflict resolved - keeping server version', 'success');
                        break;

                    case 'keep_both':
                        // Mark container number to create as new
                        record.data.container_number = record.data.container_number + '-LOCAL';
                        record.syncStatus = SYNC_STATUS.PENDING;
                        record.conflictResolved = true;
                        record.resolution = resolution;
                        store.put(record);
                        showToast('Conflict resolved - keeping both versions', 'success');
                        break;

                    default:
                        reject(new Error('Invalid resolution strategy'));
                        return;
                }

                resolve();

                // Trigger sync after resolution
                setTimeout(() => syncPendingData(), 1000);
            };

            getRequest.onerror = () => reject(getRequest.error);
        } catch (error) {
            reject(error);
        }
    });
}

/**
 * Sync pending data when online with conflict resolution
 */
async function syncPendingData() {
    if (!isOnline() || syncInProgress) return;

    syncInProgress = true;
    let syncedCount = 0;
    let failedCount = 0;
    let conflictCount = 0;

    try {
        const pendingInspections = await getPendingInspections();

        if (pendingInspections.length === 0) {
            syncInProgress = false;
            return;
        }

        logSyncEvent('SYNC_START', { pendingCount: pendingInspections.length });
        console.log(`🔄 Starting sync of ${pendingInspections.length} inspections...`);

        for (const inspection of pendingInspections) {
            try {
                // Update status to syncing
                await updateOfflineRecord(inspection.localId, { syncStatus: SYNC_STATUS.SYNCING });

                // Check for conflicts (skip if already resolved)
                if (!inspection.conflictResolved) {
                    const conflictCheck = await checkForConflict(inspection);

                    if (conflictCheck.hasConflict) {
                        await updateOfflineRecord(inspection.localId, {
                            syncStatus: SYNC_STATUS.CONFLICT,
                            conflictDetails: conflictCheck
                        });
                        conflictCount++;
                        console.warn(`⚠️ Conflict detected for ${inspection.data.container_number}`);
                        continue;
                    }
                }

                // Create inspection on server
                const inspResponse = await apiRequest('/api/inspections', {
                    method: 'POST',
                    body: JSON.stringify(inspection.data)
                });

                if (!inspResponse.success) {
                    throw new Error(inspResponse.message || 'Failed to create inspection');
                }

                const serverId = inspResponse.inspectionId;

                // Sync damages
                if (inspection.damages && inspection.damages.length > 0) {
                    for (const damage of inspection.damages) {
                        await apiRequest(`/api/damages/${serverId}`, {
                            method: 'POST',
                            body: JSON.stringify(damage)
                        });
                    }
                }

                // Sync photos
                if (inspection.photos && inspection.photos.length > 0) {
                    for (const photo of inspection.photos) {
                        await apiRequest(`/api/photos/upload-base64/${serverId}`, {
                            method: 'POST',
                            body: JSON.stringify({
                                image_data: photo.data,
                                latitude: photo.latitude,
                                longitude: photo.longitude,
                                captured_at: photo.timestamp
                            })
                        });
                    }
                }

                // Delete from local DB after successful sync
                await deleteFromLocalDB('pendingInspections', inspection.localId);
                syncedCount++;

                logSyncEvent('SYNC_SUCCESS', {
                    localId: inspection.localId,
                    serverId,
                    containerNumber: inspection.data.container_number
                });
                console.log(`✅ Synced: ${inspection.data.container_number}`);

            } catch (error) {
                failedCount++;

                // Update retry count and status
                const retryCount = (inspection.retryCount || 0) + 1;

                if (retryCount >= 3) {
                    await updateOfflineRecord(inspection.localId, {
                        syncStatus: SYNC_STATUS.FAILED,
                        retryCount,
                        lastError: error.message
                    });
                } else {
                    await updateOfflineRecord(inspection.localId, {
                        syncStatus: SYNC_STATUS.PENDING,
                        retryCount,
                        lastError: error.message
                    });
                }

                logSyncEvent('SYNC_FAILED', {
                    localId: inspection.localId,
                    error: error.message,
                    retryCount
                });
                console.error(`❌ Failed to sync ${inspection.data.container_number}:`, error);
            }
        }

        // Show summary
        if (syncedCount > 0) {
            showToast(`Synced ${syncedCount} inspection(s) successfully!`, 'success');
        }
        if (conflictCount > 0) {
            showToast(`${conflictCount} conflict(s) need resolution`, 'warning');
        }
        if (failedCount > 0) {
            showToast(`${failedCount} inspection(s) failed to sync`, 'error');
        }

        logSyncEvent('SYNC_COMPLETE', { syncedCount, failedCount, conflictCount });

    } catch (error) {
        console.error('Sync error:', error);
        logSyncEvent('SYNC_ERROR', { error: error.message });
    } finally {
        syncInProgress = false;
    }
}

/**
 * Get sync status summary
 * @returns {Promise<object>}
 */
async function getSyncStatus() {
    try {
        const all = await getAllFromLocalDB('pendingInspections');

        return {
            pending: all.filter(r => r.syncStatus === SYNC_STATUS.PENDING).length,
            syncing: all.filter(r => r.syncStatus === SYNC_STATUS.SYNCING).length,
            conflicts: all.filter(r => r.syncStatus === SYNC_STATUS.CONFLICT).length,
            failed: all.filter(r => r.syncStatus === SYNC_STATUS.FAILED).length,
            total: all.length
        };
    } catch (error) {
        return { pending: 0, syncing: 0, conflicts: 0, failed: 0, total: 0 };
    }
}

/**
 * Show sync status in UI
 */
async function updateSyncStatusUI() {
    const status = await getSyncStatus();
    const indicator = document.getElementById('syncStatusIndicator');

    if (indicator) {
        if (status.total === 0) {
            indicator.innerHTML = '<span class="badge badge-success">All Synced</span>';
        } else if (status.conflicts > 0) {
            indicator.innerHTML = `<span class="badge badge-warning">${status.conflicts} Conflicts</span>`;
        } else if (status.pending > 0) {
            indicator.innerHTML = `<span class="badge badge-primary">${status.pending} Pending</span>`;
        } else if (status.failed > 0) {
            indicator.innerHTML = `<span class="badge badge-danger">${status.failed} Failed</span>`;
        }
    }
}

// Listen for online/offline events
window.addEventListener('online', () => {
    showToast('Back online! Syncing data...', 'success');
    syncPendingData();
});

window.addEventListener('offline', () => {
    showToast('You are offline. Data will be saved locally.', 'warning');
});

// Periodic sync check (every 30 seconds when online)
setInterval(() => {
    if (isOnline() && !syncInProgress) {
        syncPendingData();
        updateSyncStatusUI();
    }
}, 30000);

// =============================================================================
// INITIALIZATION
// =============================================================================

document.addEventListener('DOMContentLoaded', () => {
    // Initialize IndexedDB
    openDatabase().catch(console.error);

    // Initialize navigation if logged in
    if (isAuthenticated()) {
        initNavigation();
        initMobileMenu();
        updateSyncStatusUI();
    }
});
