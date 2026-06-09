/**
 * Caja Fuerte - Session State Management
 * Session key held in memory only - never stored
 * Auto-lock timer with configurable timeout
 */

// Session states
const STATES = {
  LOCKED: 'LOCKED',
  UNLOCKED: 'UNLOCKED',
  EDITING: 'EDITING',
  ADDING: 'ADDING'
};

// Default auto-lock timeout (5 minutes)
const DEFAULT_AUTO_LOCK_TIMEOUT = 5 * 60 * 1000;

// Event types for state changes
const EVENTS = {
  STATE_CHANGED: 'SESSION_STATE_CHANGED',
  TIMER_WARNING: 'SESSION_TIMER_WARNING',
  TIMER_RESET: 'SESSION_TIMER_RESET'
};

// Session state
let currentState = STATES.LOCKED;
let sessionKey = null;
let activeSlot = null; // 'real' | 'decoy' - which slot the session unlocked
let autoLockTimer = null;
let autoLockTimeout = DEFAULT_AUTO_LOCK_TIMEOUT;
let lastActivityTime = Date.now();

// Event listeners
const listeners = {
  [EVENTS.STATE_CHANGED]: [],
  [EVENTS.TIMER_WARNING]: [],
  [EVENTS.TIMER_RESET]: []
};

/**
 * Get current session state
 * @returns {string}
 */
function getState() {
  return currentState;
}

/**
 * Check if vault is currently unlocked
 * @returns {boolean}
 */
function isUnlocked() {
  return currentState !== STATES.LOCKED && sessionKey !== null;
}

/**
 * Get current session key (only available when unlocked)
 * @returns {string|null}
 */
function getSessionKey() {
  return sessionKey;
}

/**
 * Set the in-memory session key and transition the session into the UNLOCKED
 * state, starting the auto-lock timer.
 *
 * index.js OWNS key derivation: it derives the AES key (via crypto.deriveKey)
 * and password verification, then calls this single function. The session
 * module deliberately does NOT re-derive the key (no deriveKeyFn double path).
 * @param {CryptoKey} key - Derived AES session key (held in memory only)
 * @param {string} [slot] - Active slot ('real' | 'decoy') this session opened.
 *   Held in memory only and never surfaced via getSessionInfo().
 */
function setSessionKey(key, slot) {
  if (!key) {
    throw new Error('Invalid session key: key is null or undefined');
  }
  sessionKey = key;
  activeSlot = slot === 'decoy' ? 'decoy' : 'real';

  // Transition to unlocked and (re)start the auto-lock timer.
  transitionTo(STATES.UNLOCKED, { manual: true });
  startAutoLockTimer();
}

/**
 * Get the active slot for the current session ('real' | 'decoy'), or null when
 * locked. Used internally by index.js to scope storage operations; deliberately
 * NOT exposed through getSessionInfo() (the UI must not learn the slot).
 * @returns {string|null}
 */
function getActiveSlot() {
  return activeSlot;
}

/**
 * Notify all listeners of an event
 * @param {string} eventType - Event type from EVENTS
 * @param {Object} data - Event data
 */
function notifyListeners(eventType, data = {}) {
  const handlers = listeners[eventType] || [];
  handlers.forEach(handler => {
    try {
      handler({ type: eventType, data, timestamp: Date.now() });
    } catch (error) {
      console.error(`Error in session event listener:`, error);
    }
  });
}

/**
 * Transition to a new state
 * @param {string} newState - New state from STATES
 * @param {Object} context - Optional context data
 */
function transitionTo(newState, context = {}) {
  if (!Object.values(STATES).includes(newState)) {
    throw new Error(`Invalid state: ${newState}`);
  }

  const previousState = currentState;
  currentState = newState;

  notifyListeners(EVENTS.STATE_CHANGED, {
    previousState,
    currentState: newState,
    ...context
  });
}

/**
 * Lock the vault - clears session key and resets state
 * @param {string} [reason='manual'] - 'manual' (user/explicit) or 'timeout' (auto-lock)
 */
function lock(reason = 'manual') {
  // Clear the session key and active slot
  if (sessionKey) {
    sessionKey = null;
  }
  activeSlot = null;

  // Clear auto-lock timer
  if (autoLockTimer) {
    clearTimeout(autoLockTimer);
    autoLockTimer = null;
  }

  // Transition to locked state
  transitionTo(STATES.LOCKED, { manual: reason !== 'timeout', reason });

  // Notify that session ended
  notifyListeners(EVENTS.TIMER_WARNING, { locked: true, reason });
}

/**
 * Set vault to editing mode
 */
function startEditing() {
  if (!isUnlocked()) {
    throw new Error('Cannot edit: vault is locked');
  }
  transitionTo(STATES.EDITING);
}

/**
 * Set vault to adding mode
 */
function startAdding() {
  if (!isUnlocked()) {
    throw new Error('Cannot add: vault is locked');
  }
  transitionTo(STATES.ADDING);
}

/**
 * Return to unlocked state from editing or adding
 */
function finishOperation() {
  if (currentState === STATES.EDITING || currentState === STATES.ADDING) {
    transitionTo(STATES.UNLOCKED);
    resetAutoLockTimer();
  }
}

/**
 * Record user activity - resets auto-lock timer
 */
function recordActivity() {
  lastActivityTime = Date.now();
  resetAutoLockTimer();
  notifyListeners(EVENTS.TIMER_RESET, { lastActivity: lastActivityTime });
}

/**
 * Start the auto-lock timer
 */
function startAutoLockTimer() {
  // Clear any existing timer
  if (autoLockTimer) {
    clearTimeout(autoLockTimer);
  }

  // Schedule lock callback
  autoLockTimer = setTimeout(() => {
    const elapsed = Date.now() - lastActivityTime;
    if (elapsed >= autoLockTimeout) {
      lock('timeout');
    }
  }, autoLockTimeout);
}

/**
 * Reset the auto-lock timer (called on user activity)
 */
function resetAutoLockTimer() {
  lastActivityTime = Date.now();

  // If locked, don't restart timer
  if (currentState === STATES.LOCKED) {
    return;
  }

  startAutoLockTimer();
}

/**
 * Set auto-lock timeout
 * @param {number} milliseconds - Timeout in milliseconds
 */
function setAutoLockTimeout(milliseconds) {
  if (typeof milliseconds !== 'number' || milliseconds < 0) {
    throw new Error('Invalid timeout value');
  }

  autoLockTimeout = milliseconds;

  // If currently unlocked, restart timer with new timeout
  if (isUnlocked()) {
    startAutoLockTimer();
  }
}

/**
 * Get remaining time until auto-lock
 * @returns {number} - Milliseconds remaining, or -1 if locked
 */
function getRemainingTime() {
  if (currentState === STATES.LOCKED || !lastActivityTime) {
    return -1;
  }

  const elapsed = Date.now() - lastActivityTime;
  const remaining = autoLockTimeout - elapsed;
  return Math.max(0, remaining);
}

/**
 * Add event listener
 * @param {string} eventType - Event type from EVENTS
 * @param {Function} handler - Callback function
 * @returns {Function} - Unsubscribe function
 */
function on(eventType, handler) {
  if (!Object.values(EVENTS).includes(eventType)) {
    throw new Error(`Invalid event type: ${eventType}`);
  }

  if (typeof handler !== 'function') {
    throw new Error('Invalid handler: must be a function');
  }

  listeners[eventType].push(handler);

  // Return unsubscribe function
  return () => {
    const index = listeners[eventType].indexOf(handler);
    if (index > -1) {
      listeners[eventType].splice(index, 1);
    }
  };
}

/**
 * Remove event listener
 * @param {string} eventType - Event type from EVENTS
 * @param {Function} handler - Callback function to remove
 */
function off(eventType, handler) {
  if (!Object.values(EVENTS).includes(eventType)) {
    throw new Error(`Invalid event type: ${eventType}`);
  }

  const handlers = listeners[eventType];
  const index = handlers.indexOf(handler);
  if (index > -1) {
    handlers.splice(index, 1);
  }
}

/**
 * Get session info (safe to expose to UI)
 * @returns {Object}
 */
function getSessionInfo() {
  return {
    state: currentState,
    isUnlocked: isUnlocked(),
    remainingTime: getRemainingTime(),
    autoLockTimeout
  };
}

/**
 * Initialize session - sets up listeners
 */
function init() {
  // Ensure we start in locked state
  lock();
}

export {
  STATES,
  EVENTS,
  DEFAULT_AUTO_LOCK_TIMEOUT,
  getState,
  isUnlocked,
  getSessionKey,
  setSessionKey,
  getActiveSlot,
  transitionTo,
  startAutoLockTimer,
  lock,
  startEditing,
  startAdding,
  finishOperation,
  recordActivity,
  setAutoLockTimeout,
  getRemainingTime,
  on,
  off,
  getSessionInfo,
  init
};