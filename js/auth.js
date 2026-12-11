import { auth, provider, db } from './firebase-config.js';
import { signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { doc, onSnapshot, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { term } from './terminal.js';
import { state, loadTasksFromCloud, updatePrompt, resetCloudState } from './state.js';
import { applyTheme } from './theme.js';
import { askChoice } from './choice.js';
import { hasData, dataDiffers, mergeData } from './merge.js';

let currentUser = null;
let unsubscribeSnapshot = null;
let cloudDataResolver = null;
let cloudDataPromise = null;
let initialSync = null; // { uid, promise } - first cloud load for the signed-in user
let initialSyncDone = false;

// Manual sync only - no automatic cloud saves to reduce Firebase usage

// Create promise for waiting on initial cloud data
function createCloudDataPromise() {
    cloudDataPromise = new Promise((resolve) => {
        cloudDataResolver = resolve;
    });
}

// Wait for cloud data to be loaded (call this before showing UI if logged in)
export function waitForCloudData() {
    return cloudDataPromise || Promise.resolve();
}

export function initAuth() {
    // Create promise before auth check
    createCloudDataPromise();

    onAuthStateChanged(auth, async (user) => {
        updatePrompt(user);
        if (user) {
            currentUser = user;
            // Fetch cloud data once (asking about conflicts), then listen
            await ensureInitialSync(user);
        } else {
            currentUser = null;
            initialSync = null;
            initialSyncDone = false;
            resetCloudState();
            if (unsubscribeSnapshot) {
                unsubscribeSnapshot();
                unsubscribeSnapshot = null;
            }
            // Resolve promise for non-logged in users
            if (cloudDataResolver) {
                cloudDataResolver();
                cloudDataResolver = null;
            }
        }
    });
}

// First cloud load for a user. Shared by onAuthStateChanged and loginUser so
// the fetch (and a possible conflict question) happens only once.
function ensureInitialSync(user) {
    if (!initialSync || initialSync.uid !== user.uid) {
        initialSyncDone = false;
        const promise = fetchCloudDataOnce(user).then(() => {
            initialSyncDone = true;
            startCloudListener(user);
        });
        initialSync = { uid: user.uid, promise };
    }
    return initialSync.promise;
}

// Decide what to do when local data exists and differs from the cloud.
async function reconcileWithCloud(user, data) {
    const local = {
        tasks: JSON.parse(JSON.stringify(state.tasks)),
        memos: JSON.parse(JSON.stringify(state.memos)),
        archive: JSON.parse(JSON.stringify(state.archive)),
        totalCompleted: state.totalCompleted
    };

    if (!hasData(local) || !dataDiffers(local, data)) {
        loadTasksFromCloud(data);
        return;
    }

    const count = (d) => `${(d.tasks || []).length} tasks, ${(d.memos || []).length} memos, ${(d.archive || []).length} archived`;
    term.writeln(`[SYSTEM]: Local data differs from cloud.`);
    term.writeln(`          local: ${count(local)}`);
    term.writeln(`          cloud: ${count(data)}`);
    const choice = await askChoice('Keep [l]ocal, use [c]loud, or [m]erge? [M]', { l: 'local', c: 'cloud', m: 'merge' }, 'm');

    if (choice === 'cloud') {
        loadTasksFromCloud(data);
        term.writeln('[SYSTEM]: Using cloud data.');
        return;
    }

    const chosen = choice === 'local' ? local : mergeData(local, data);
    loadTasksFromCloud({ ...data, ...chosen });
    term.writeln(choice === 'local' ? '[SYSTEM]: Keeping local data.' : '[SYSTEM]: Local and cloud data merged.');
    try {
        await saveUserData(user);
        term.writeln('[SYSTEM]: Cloud updated.');
    } catch (error) {
        term.writeln(`[ERROR]: Could not update cloud: ${error.message}. Run "sync" to retry.`);
    }
}

// One-time fetch of cloud data (used on initial load and sign-in)
async function fetchCloudDataOnce(user) {
    try {
        const docRef = doc(db, "users", user.uid);
        const docSnap = await getDoc(docRef);

        if (docSnap.exists()) {
            const data = docSnap.data();
            await reconcileWithCloud(user, data);
            if (data.theme) {
                applyTheme(state.currentTheme);
            }
        }
    } catch (error) {
        console.error("Error fetching cloud data:", error);
    } finally {
        // Resolve the startup promise either way so the app isn't blocked
        if (cloudDataResolver) {
            cloudDataResolver();
            cloudDataResolver = null;
        }
    }
}

function startCloudListener(user) {
    if (unsubscribeSnapshot) unsubscribeSnapshot();

    let isFirstSnapshot = true; // Skip first snapshot (we already fetched via getDoc)
    const docRef = doc(db, "users", user.uid);

    unsubscribeSnapshot = onSnapshot(docRef, async (docSnap) => {
        // Skip first snapshot - we already loaded data via getDoc
        if (isFirstSnapshot) {
            isFirstSnapshot = false;
            return;
        }

        // Metadata change only (e.g., local write acknowledged) - skip
        if (docSnap.metadata.hasPendingWrites) return;

        if (docSnap.exists()) {
            const data = docSnap.data();
            loadTasksFromCloud(data);

            // Apply theme if changed from another device
            if (data.theme && data.theme !== state.currentTheme) {
                applyTheme(data.theme);
            }
        } else {
            // New user - first save will create the doc
            try {
                await saveUserData(user);
            } catch (error) {
                console.error("Error creating cloud document:", error);
            }
        }
    }, (error) => {
        console.error("Cloud listener error:", error);
    });
}

export function getCurrentUser() {
    return currentUser;
}

// Manual sync function - call this explicitly to save to cloud
export async function manualSync() {
    if (!currentUser) {
        return { success: false, message: 'Not logged in. Use "signin" first.' };
    }
    if (!initialSyncDone) {
        // Don't overwrite cloud data before it has been loaded/reconciled
        return { success: false, message: 'Cloud data not loaded yet. Try again in a moment.' };
    }
    try {
        await saveUserData(currentUser);
        return { success: true, message: 'Data synced to cloud.' };
    } catch (error) {
        return { success: false, message: `Sync failed: ${error.message}` };
    }
}

export async function loginUser() {
    try {
        term.writeln('[SYSTEM]: Initiating secure connection with Google Identity Services...');
        const result = await signInWithPopup(auth, provider);
        const user = result.user;
        currentUser = user;
        updatePrompt(user);
        term.writeln(`[SYSTEM]: Authentication successful. Identity: ${user.email}`);
        await ensureInitialSync(user);
    } catch (error) {
        term.writeln(`[ERROR]: Login failed. ${error.message}`);
    }
}

export async function logoutUser() {
    try {
        if (unsubscribeSnapshot) {
            unsubscribeSnapshot();
            unsubscribeSnapshot = null;
        }
        await signOut(auth);
        currentUser = null;
        initialSync = null;
        initialSyncDone = false;
        updatePrompt(null);
        term.writeln('[SYSTEM]: Disconnected from cloud. Returning to local mode.');
    } catch (error) {
        term.writeln(`[ERROR]: Logout failed. ${error.message}`);
    }
}

export async function saveUserData(user) {
    if (!user) return;
    // Errors propagate so callers (e.g. "sync") can report the failure.
    await setDoc(doc(db, "users", user.uid), {
        tasks: state.tasks,
        memos: state.memos,
        archive: state.archive,
        theme: state.currentTheme,
        totalCompleted: state.totalCompleted,
        commandHistory: state.commandHistory,
        lastUpdated: new Date()
    });
}
