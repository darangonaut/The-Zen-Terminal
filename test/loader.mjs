const MOCKS = {
    'firebase-app.js': 'firebase-app.mjs',
    'firebase-auth.js': 'firebase-auth.mjs',
    'firebase-firestore.js': 'firebase-firestore.mjs'
};

export async function resolve(specifier, context, next) {
    if (specifier.startsWith('https://www.gstatic.com/firebasejs/')) {
        const name = specifier.split('/').pop();
        if (MOCKS[name]) {
            return { url: new URL(`./mocks/${MOCKS[name]}`, import.meta.url).href, shortCircuit: true };
        }
    }
    return next(specifier, context);
}
