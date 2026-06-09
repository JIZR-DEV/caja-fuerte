/**
 * Caja Fuerte - Background Service Worker
 * Implements the popup <-> service worker message protocol (contract Section 5).
 * Actions (EXACT set): getState, unlock, lock, getLinks, addLink, updateLink,
 * deleteLink, openLink, setDecoyPassword.
 */

import {
  initVault,
  unlockVault,
  lockVault,
  getLinks,
  addLink,
  updateLink,
  deleteLink,
  openLink,
  getState,
  setDecoyPassword,
  exportVault,
  importVault,
  setAutoLockTimeout
} from '../vault/index.js';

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
  handleMessage(message)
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
      const links = isUnlocked ? await getLinks() : [];
      // autoLockTimeout lets the popup enforce the inactivity lock while open.
      return { success: true, isUnlocked, setupComplete, links, autoLockTimeout: state.autoLockTimeout };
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
        const links = await unlockVault(message.password);
        return { success: true, links };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    case 'lock':
      lockVault();
      return { success: true };

    case 'getLinks': {
      const links = await getLinks(message.query);
      return { success: true, links };
    }

    case 'addLink': {
      const link = await addLink(message.link);
      return { success: true, link };
    }

    case 'updateLink': {
      const link = await updateLink(message.id, message.updates);
      return { success: true, link };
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

// Initialize the vault on service-worker start.
async function initialize() {
  try {
    await initVault();
    console.log('Caja Fuerte vault initialized');
  } catch (error) {
    console.error('Failed to initialize vault:', error);
  }
}

initialize();
