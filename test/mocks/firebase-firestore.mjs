// Atrapa Firestore. Test nastaví fake.getDoc (napr. aby zlyhalo)
// a v fake.writes vidí každé volanie setDoc.
export const fake = {
    getDoc: async () => ({ exists: () => false }),
    writes: [],
    snapshotListeners: 0,
    reset() {
        this.getDoc = async () => ({ exists: () => false });
        this.writes = [];
        this.snapshotListeners = 0;
    }
};

export function initializeFirestore() { return {}; }
export function getFirestore() { return {}; }
export function doc(_db, ...path) { return { path: path.join('/') }; }
export function getDoc(ref) { return fake.getDoc(ref); }
export async function setDoc(ref, data) { fake.writes.push({ path: ref.path, data }); }
export function onSnapshot() {
    fake.snapshotListeners++;
    return () => { fake.snapshotListeners--; };
}
