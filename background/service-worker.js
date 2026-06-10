/**
 * Caja Fuerte - Background Service Worker
 * Implements the popup <-> service worker message protocol.
 * Actions: getState, unlock, lock, getEntries, addEntry, updateEntry,
 * deleteLink, openLink, setDecoyPassword, exportVault, importVault,
 * setAutoLockTimeout. The pre-v3 names getLinks/addLink/updateLink are kept
 * as aliases of the same handlers.
 */

import {
  initVault,
  unlockVault,
  lockVault,
  getEntries,
  addEntry,
  updateEntry,
  deleteLink,
  openLink,
  getState,
  setDecoyPassword,
  exportVault,
  importVault,
  setAutoLockTimeout
} from '../vault/index.js';

// Vault initialization gate. On an MV3 cold start the first popup message can
// arrive while initVault() is still awaiting IndexedDB/storage; without this
// gate getState could report setupComplete=false for an EXISTING vault (re-
// triggering onboarding) and unlock could fail with 'Vault not initialized'.
// A failed init clears the cached promise so the next message retries.
let readyPromise = null;
function ensureInitialized() {
  if (!readyPromise) {
    readyPromise = initVault().catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

// Message listener for popup communication.
// Handlers reply via sendResponse; the listener returns true to keep the
// message channel open for the async response.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Defense in depth: only accept messages from this extension's own contexts
  // (the popup). There is no externally_connectable, so web pages already
  // cannot reach this listener; this rejects anything unexpected explicitly.
  if (sender && sender.id && sender.id !== chrome.runtime.id) {
    sendResponse({ success: false, error: 'Unauthorized sender' });
    return false;
  }
  ensureInitialized()
    .then(() => handleMessage(message))
    .then(sendResponse)
    .catch((error) => sendResponse({ success: false, error: error.message }));
  return true; // Keep channel open for async response.
});

// Handle messages from the popup. Each branch resolves to the exact shape
// described in contract Section 5.
async function handleMessage(message) {
  if (!message || typeof message !== 'object') {
    return { success: false, error: 'Invalid message' };
  }
  const { action } = message;

  switch (action) {
    case 'getState': {
      const state = getState();
      const isUnlocked = !!state.isUnlocked;
      const setupComplete = !!state.setupComplete;
      const entries = isUnlocked ? await getEntries() : [];
      // autoLockTimeout lets the popup enforce the inactivity lock while open.
      // `links` is the pre-v3 alias of `entries` (same array).
      return {
        success: true,
        isUnlocked,
        setupComplete,
        entries,
        links: entries,
        autoLockTimeout: state.autoLockTimeout
      };
    }

    case 'setAutoLockTimeout': {
      try {
        setAutoLockTimeout(message.timeout);
        return { success: true };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    case 'unlock': {
      try {
        const entries = await unlockVault(message.password);
        return { success: true, entries, links: entries };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    case 'lock':
      lockVault();
      return { success: true };

    case 'getEntries':
    case 'getLinks': {
      const entries = await getEntries(message.query);
      return { success: true, entries, links: entries };
    }

    case 'addEntry':
    case 'addLink': {
      const entry = await addEntry(message.entry || message.link);
      return { success: true, entry, link: entry };
    }

    case 'updateEntry':
    case 'updateLink': {
      const entry = await updateEntry(message.id, message.updates);
      return { success: true, entry, link: entry };
    }

    case 'deleteLink':
      await deleteLink(message.id);
      return { success: true };

    case 'openLink': {
      try {
        const { url } = await openLink(message.id);
        return { success: true, url };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    case 'setDecoyPassword': {
      try {
        await setDecoyPassword(message.currentPassword, message.decoyPassword, message.decoyLinks);
        return { success: true };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    case 'exportVault': {
      try {
        const { backup, count } = await exportVault(message.passphrase);
        return { success: true, backup, count };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    case 'importVault': {
      try {
        const { imported, skipped } = await importVault(message.text, message.passphrase);
        return { success: true, imported, skipped };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    default:
      return { success: false, error: 'Unknown action' };
  }
}

// Kick off initialization on service-worker start; message handlers await the
// same promise via ensureInitialized().
ensureInitialized()
  .then(() => console.log('Caja Fuerte vault initialized'))
  .catch((error) => console.error('Failed to initialize vault:', error));
