/**
 * Caja Fuerte - IndexedDB Storage Layer
 * Stores encrypted url/title/body/username/tags plus display metadata
 * (type, cipher, timestamps). Records use numeric autoIncrement ids.
 * Search/filtering happens in the index/UI layer over decrypted plaintext -
 * this layer does not filter.
 */

const DB_NAME = 'CajaFuerteDB';
const DB_VERSION = 3;
const STORE_NAME = 'links';

let dbInstance = null;

/**
 * Open or create the IndexedDB database
 * @returns {Promise<IDBDatabase>}
 */
async function openDatabase() {
  if (dbInstance) {
    return dbInstance;
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      reject(new Error(`Failed to open database: ${request.error?.message || 'Unknown error'}`));
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      const transaction = event.target.transaction;
      const oldVersion = event.oldVersion;

      let store;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        // Fresh install (oldVersion === 0). Numeric autoIncrement ids - the UI
        // never invents ids.
        store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });

        // Index only on non-sensitive timestamp; do not index encrypted fields
        // or tags (filtering is done over decrypted plaintext, not here).
        store.createIndex('createdAt', 'createdAt', { unique: false });
      } else {
        // Existing store - grab it from the upgrade transaction so we can add
        // indexes / migrate records.
        store = transaction.objectStore(STORE_NAME);
      }

      // v1 -> v2: add the `slot` index and stamp legacy records with the new
      // metadata fields. The new fields are PLAINTEXT policy flags by design
      // (no link content) so per-slot sweeps can run without decrypting.
      if (oldVersion < 2) {
        if (!store.indexNames.contains('slot')) {
          store.createIndex('slot', 'slot', { unique: false });
        }

        // Stamp every legacy record: slot='real' and null/zero policy fields.
        const cursorRequest = store.openCursor();
        cursorRequest.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) {
            return;
          }
          const record = cursor.value;
          let changed = false;
          if (record.slot === undefined) { record.slot = 'real'; changed = true; }
          if (record.expiresAt === undefined) { record.expiresAt = null; changed = true; }
          if (record.maxOpens === undefined) { record.maxOpens = null; changed = true; }
          if (record.openCount === undefined) { record.openCount = 0; changed = true; }
          if (record.unlockAt === undefined) { record.unlockAt = null; changed = true; }
          if (changed) {
            cursor.update(record);
          }
          cursor.continue();
        };
      }

      // v2 -> v3: multi-type vault. Every legacy record becomes type='link';
      // the new encrypted fields default to null. The legacy plaintext `tags`
      // field (never exposed in the UI, always empty) is dropped - v3 tags
      // live encrypted in `encryptedTags`. `type` stays PLAINTEXT by design
      // (like the policy flags) so the UI can filter/count without decrypting.
      if (oldVersion < 3) {
        const v3Cursor = store.openCursor();
        v3Cursor.onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) {
            return;
          }
          const record = cursor.value;
          let changed = false;
          if (record.type === undefined) { record.type = 'link'; changed = true; }
          if (record.encryptedBody === undefined) { record.encryptedBody = null; changed = true; }
          if (record.encryptedUsername === undefined) { record.encryptedUsername = null; changed = true; }
          if (record.encryptedTags === undefined) { record.encryptedTags = null; changed = true; }
          if ('tags' in record) { delete record.tags; changed = true; }
          if (changed) {
            cursor.update(record);
          }
          cursor.continue();
        };
      }
    };
  });
}

/**
 * Add a new entry (link/note/password) to the vault.
 * Caller (vault/index.js) supplies AES ciphertext for the content fields and
 * the plaintext display metadata (type, cipher). Returns the numeric
 * autoIncrement id so index.js can build the full decrypted record without a
 * refetch.
 * @param {Object} linkData - { type, encryptedUrl, encryptedTitle,
 *   encryptedBody, encryptedUsername, encryptedTags, cipher,
 *   slot, expiresAt, maxOpens, openCount, unlockAt }
 * @returns {Promise<number>} - The numeric ID of the newly created entry
 */
async function addLink(linkData) {
  if (!linkData || typeof linkData !== 'object') {
    throw new Error('Invalid link data: must be an object');
  }

  const type = linkData.type === 'note' || linkData.type === 'password'
    ? linkData.type
    : 'link';

  // Links must carry a URL; notes/passwords carry their content in
  // encryptedBody (semantic validation happens in index.js).
  if (type === 'link' && !linkData.encryptedUrl) {
    throw new Error('encryptedUrl is required');
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const now = Date.now();
    const entry = {
      type,
      encryptedUrl: linkData.encryptedUrl || null,
      encryptedTitle: linkData.encryptedTitle || '',
      encryptedBody: linkData.encryptedBody || null,
      encryptedUsername: linkData.encryptedUsername || null,
      encryptedTags: linkData.encryptedTags || null,
      cipher: linkData.cipher || 'none',
      slot: linkData.slot === 'decoy' ? 'decoy' : 'real',
      expiresAt: linkData.expiresAt != null ? linkData.expiresAt : null,
      maxOpens: linkData.maxOpens != null ? linkData.maxOpens : null,
      openCount: typeof linkData.openCount === 'number' ? linkData.openCount : 0,
      unlockAt: linkData.unlockAt != null ? linkData.unlockAt : null,
      createdAt: now,
      updatedAt: now
    };

    const request = store.add(entry);

    request.onsuccess = () => {
      // request.result is the numeric autoIncrement id
      resolve(request.result);
    };

    request.onerror = () => {
      reject(new Error(`Failed to add link: ${request.error?.message || 'Unknown error'}`));
    };

    request.onblocked = () => {
      reject(new Error('Database operation blocked - please close other tabs'));
    };
  });
}

/**
 * Get a link by ID
 * @param {number} id - Link ID
 * @returns {Promise<Object|null>}
 */
async function getLink(id) {
  if (typeof id !== 'number' || id < 0) {
    throw new Error('Invalid link ID');
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);

    request.onsuccess = () => {
      resolve(request.result || null);
    };

    request.onerror = () => {
      reject(new Error(`Failed to get link: ${request.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Get all links from the vault
 * @returns {Promise<Array>}
 */
async function getAllLinks() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      resolve(request.result || []);
    };

    request.onerror = () => {
      reject(new Error(`Failed to get all links: ${request.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Return all stored links.
 *
 * Searching/filtering CANNOT happen at this layer: url and title are AES
 * ciphertext, and tags are not used as a queryable plaintext index. Real
 * search must run in the index/UI layer over decrypted plaintext. This
 * function therefore just returns every record (same as getAllLinks); the
 * `query` argument is accepted for API compatibility but intentionally ignored.
 * @returns {Promise<Array>}
 */
async function searchLinks() {
  return getAllLinks();
}

/**
 * Update an existing link.
 * Merges the (pre-encrypted) updates onto the stored record and returns the
 * full merged record (including its numeric id) so index.js can decrypt and
 * return the complete record to the UI without a refetch.
 * @param {number} id - Numeric link ID
 * @param {Object} updates - Fields to update (encryptedUrl/encryptedTitle/cipher/tags)
 * @returns {Promise<Object>} - The full merged stored record
 */
async function updateLink(id, updates) {
  if (typeof id !== 'number' || id < 0) {
    throw new Error('Invalid link ID');
  }

  if (!updates || typeof updates !== 'object') {
    throw new Error('Invalid updates: must be an object');
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    const getRequest = store.get(id);

    getRequest.onsuccess = () => {
      const existing = getRequest.result;
      if (!existing) {
        reject(new Error(`Link with ID ${id} not found`));
        return;
      }

      const updated = {
        ...existing,
        ...updates,
        // id and createdAt are preserved from the existing record; never let
        // updates overwrite the numeric keyPath id.
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: Date.now()
      };

      const putRequest = store.put(updated);

      putRequest.onsuccess = () => {
        // Return the full merged record (with its numeric id) so the caller
        // can build the complete decrypted record for the UI.
        resolve(updated);
      };

      putRequest.onerror = () => {
        reject(new Error(`Failed to update link: ${putRequest.error?.message || 'Unknown error'}`));
      };
    };

    getRequest.onerror = () => {
      reject(new Error(`Failed to retrieve link for update: ${getRequest.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Delete a link by ID
 * @param {number} id - Link ID
 * @returns {Promise<boolean>}
 */
async function deleteLink(id) {
  if (typeof id !== 'number' || id < 0) {
    throw new Error('Invalid link ID');
  }

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);

    request.onsuccess = () => {
      resolve(true);
    };

    request.onerror = () => {
      reject(new Error(`Failed to delete link: ${request.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Get total count of links in vault
 * @returns {Promise<number>}
 */
async function getLinkCount() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.count();

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(new Error(`Failed to count links: ${request.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Clear all links from the vault (use with caution)
 * @returns {Promise<boolean>}
 */
async function clearAllLinks() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.clear();

    request.onsuccess = () => {
      resolve(true);
    };

    request.onerror = () => {
      reject(new Error(`Failed to clear links: ${request.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Get all links belonging to a single slot ('real' | 'decoy').
 * Uses the `slot` index so we never touch the other slot's records.
 * @param {string} slot
 * @returns {Promise<Array>}
 */
async function getLinksBySlot(slot) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const index = store.index('slot');
    const request = index.getAll(IDBKeyRange.only(slot));

    request.onsuccess = () => {
      resolve(request.result || []);
    };

    request.onerror = () => {
      reject(new Error(`Failed to get links by slot: ${request.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Hard-delete every record belonging to a single slot. Used when re-seeding
 * the decoy slot (setDecoyPassword).
 * @param {string} slot
 * @returns {Promise<number>} count of deleted records
 */
async function deleteLinksBySlot(slot) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const index = store.index('slot');
    const cursorRequest = index.openCursor(IDBKeyRange.only(slot));
    let deleted = 0;

    cursorRequest.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        cursor.delete();
        deleted += 1;
        cursor.continue();
      } else {
        resolve(deleted);
      }
    };

    cursorRequest.onerror = () => {
      reject(new Error(`Failed to delete links by slot: ${cursorRequest.error?.message || 'Unknown error'}`));
    };
  });
}

/**
 * Close database connection
 */
function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export {
  openDatabase,
  addLink,
  getLink,
  getAllLinks,
  getLinksBySlot,
  deleteLinksBySlot,
  searchLinks,
  updateLink,
  deleteLink,
  getLinkCount,
  clearAllLinks,
  closeDatabase
};