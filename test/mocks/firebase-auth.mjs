// Atrapa Firebase Auth: test volá auth.emit(user), čo spustí onAuthStateChanged.
export const fake = { listener: null };

export function getAuth() {
    return {};
}
export class GoogleAuthProvider {}
export function onAuthStateChanged(_auth, cb) {
    fake.listener = cb;
    return () => { fake.listener = null; };
}
export async function signInWithPopup() {
    throw new Error('not used in tests');
}
export async function signOut() {}
