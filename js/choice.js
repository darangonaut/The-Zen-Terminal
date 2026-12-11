// SINGLE-KEY CHOICE PROMPT
// Lets a module ask the user a one-key question inside the terminal.
// While a choice is pending, the input manager routes keystrokes here.
import { term } from './terminal.js';

let pending = null;

export function isChoiceActive() {
    return pending !== null;
}

// options: { l: 'local', c: 'cloud', m: 'merge' }, defaultKey: key used on Enter
export function askChoice(question, options, defaultKey) {
    term.write(`\r\n${question} `);
    return new Promise((resolve) => {
        pending = { options, defaultKey, resolve };
    });
}

export function handleChoiceInput(e) {
    if (!pending) return;
    let key = e.toLowerCase();
    if (key === '\r') key = pending.defaultKey;
    if (!Object.prototype.hasOwnProperty.call(pending.options, key)) return;
    const { options, resolve } = pending;
    pending = null;
    term.writeln(key);
    resolve(options[key]);
}
