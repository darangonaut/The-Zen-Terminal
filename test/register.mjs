// Presmeruje Firebase importy z gstatic.com na atrapy v test/mocks
// a pripraví globály z prehliadača, ktoré moduly potrebujú pri importe.
import { register } from 'node:module';

register('./loader.mjs', import.meta.url);

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
};
globalThis.Terminal = class {
    constructor() { this.options = {}; this.output = []; }
    loadAddon() {}
    write(s) { this.output.push(s); }
    writeln(s) { this.output.push(s); }
};
globalThis.FitAddon = { FitAddon: class { fit() {} } };
