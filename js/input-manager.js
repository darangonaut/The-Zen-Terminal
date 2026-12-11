// INPUT MANAGER
// Handles all keyboard inputs and routes them to appropriate modules

import { state, addToHistory } from './state.js';
import { handleCommand, handleAutocomplete } from './commands.js';
import { playKeySound } from './audio.js';
import { themeSelectionActive, handleThemeInput } from './theme.js';
import { isFocusActive, handleFocusInput, resizeMatrix } from './focus.js';
import { isBreakActive, handleBreakInput } from './break.js';
import { isChoiceActive, handleChoiceInput } from './choice.js';

export class InputManager {
    constructor(term, fitAddon) {
        this.term = term;
        this.fitAddon = fitAddon;
        this.inputBuffer = ''; // Local input state
        this.cursorIndex = 0; // Current cursor position within buffer

        // Store listener references for cleanup
        this._resizeHandler = null;
        this._keydownHandler = null;
    }

    init() {
        this.setupGlobalListeners();
        this.setupTerminalHandlers();
    }

    setupGlobalListeners() {
        // Remove existing listeners if present (prevent duplicates)
        this.removeGlobalListeners();

        // Resize Listener
        this._resizeHandler = () => {
            this.fitAddon.fit();
            if (isFocusActive()) resizeMatrix();
        };
        window.addEventListener('resize', this._resizeHandler);

        // Global Keydown (Shortcuts & Escapes)
        this._keydownHandler = (e) => {
            // Prevent default Tab behavior globally
            if (e.key === 'Tab') {
                e.preventDefault();
            }

            // Handle Focus/Break Mode Exit (Global listener because terminal is hidden)
            if (isFocusActive()) {
                if (e.key === 'q' || e.key === 'Q' || e.key === 'Escape') {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    handleFocusInput(e.key);
                }
            } else if (isBreakActive()) {
                if (e.key === 'q' || e.key === 'Q' || e.key === 'Escape') {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    handleBreakInput(e.key);
                }
            }
        };
        window.addEventListener('keydown', this._keydownHandler, { capture: true });
    }

    removeGlobalListeners() {
        if (this._resizeHandler) {
            window.removeEventListener('resize', this._resizeHandler);
            this._resizeHandler = null;
        }
        if (this._keydownHandler) {
            window.removeEventListener('keydown', this._keydownHandler, { capture: true });
            this._keydownHandler = null;
        }
    }

    dispose() {
        // Clean up global listeners
        this.removeGlobalListeners();

        // Clean up terminal listeners
        if (this.dataListener) {
            this.dataListener.dispose();
            this.dataListener = null;
        }

        this.inputBuffer = '';
        this.cursorIndex = 0;
    }

    renderLine() {
        // Clear from cursor to start of line, then write prompt and buffer
        // \r moves to start, \x1b[K clears from cursor to end
        this.term.write('\r\x1b[K' + state.prompt + this.inputBuffer);
        
        // Move cursor back to the correct position
        const moveLeft = this.inputBuffer.length - this.cursorIndex;
        if (moveLeft > 0) {
            for (let i = 0; i < moveLeft; i++) {
                this.term.write('\u001b[D');
            }
        }
    }

    setInput(newInput) {
        this.inputBuffer = newInput;
        this.cursorIndex = this.inputBuffer.length;
        this.renderLine();
    }

    setupTerminalHandlers() {
        // Dispose existing listeners if any (prevent duplication on re-init)
        if (this.dataListener) {
            this.dataListener.dispose();
        }

        // Custom Key Handler for Tab Autocomplete
        this.term.attachCustomKeyEventHandler((arg) => {
            // 1. Block input if in special modes
            if (isFocusActive() || isBreakActive()) {
                return false;
            }

            if (arg.key === 'Tab') {
                if (arg.type === 'keydown') {
                    arg.preventDefault();
                    arg.stopPropagation();
                    handleAutocomplete(this.inputBuffer, (newInput) => {
                        this.setInput(newInput);
                    });
                }
                return false;
            }
            return true;
        });

        // Main Data Handler
        this.dataListener = this.term.onData(async (e) => {
            if (isFocusActive() || isBreakActive()) return;

            // Sound Feedback
            if (e.length === 1 && e.charCodeAt(0) >= 32) {
                playKeySound();
            }

            // 0. Pending one-key question (e.g. sign-in data conflict)
            if (isChoiceActive()) {
                handleChoiceInput(e);
                return;
            }

            // 1. Theme Selection Mode
            if (themeSelectionActive) {
                handleThemeInput(e);
                return;
            }

            // 2. Standard Mode
            await this.handleStandardInput(e);
        });
    }

    async handleStandardInput(e) {
        switch (e) {
            case '\r': // Enter
                playKeySound();
                if (this.inputBuffer.trim().length > 0) {
                    addToHistory(this.inputBuffer);
                }
                await handleCommand(this.inputBuffer);
                this.inputBuffer = '';
                this.cursorIndex = 0;
                // Check active modes again before printing prompt
                if (!isFocusActive() && !isBreakActive() && !themeSelectionActive) {
                    this.term.write(`\r\n${state.prompt}`);
                }
                break;
            case '\u007F': // Backspace
                playKeySound();
                if (this.cursorIndex > 0) {
                    // Remove character at cursorIndex - 1
                    this.inputBuffer = this.inputBuffer.slice(0, this.cursorIndex - 1) + 
                                     this.inputBuffer.slice(this.cursorIndex);
                    this.cursorIndex--;
                    this.renderLine();
                }
                break;
            case '\u001b[A': // Arrow Up
                if (state.historyIndex > 0) {
                    state.historyIndex--;
                    const histCmd = state.commandHistory[state.historyIndex];
                    if (histCmd !== undefined) this.setInput(histCmd);
                }
                break;
            case '\u001b[B': // Arrow Down
                if (state.historyIndex < state.commandHistory.length - 1) {
                    state.historyIndex++;
                    const histCmd = state.commandHistory[state.historyIndex];
                    if (histCmd !== undefined) this.setInput(histCmd);
                } else {
                    state.historyIndex = state.commandHistory.length;
                    this.setInput('');
                }
                break;
            case '\u001b[D': // Arrow Left
                if (this.cursorIndex > 0) {
                    this.cursorIndex--;
                    this.term.write('\u001b[D');
                }
                break;
            case '\u001b[C': // Arrow Right
                if (this.cursorIndex < this.inputBuffer.length) {
                    this.cursorIndex++;
                    this.term.write('\u001b[C');
                }
                break;
            case '\t': // Tab handled by custom handler
                break;
            default:
                // Accept any printable text (incl. non-ASCII letters and pasted
                // strings); ignore escape sequences and strip control characters.
                if (!e.startsWith('\u001b')) {
                    const text = e.replace(/[\u0000-\u001f\u007f]/g, '');
                    if (text.length === 0) break;
                    // Insert text at cursorIndex
                    this.inputBuffer = this.inputBuffer.slice(0, this.cursorIndex) +
                                     text +
                                     this.inputBuffer.slice(this.cursorIndex);
                    this.cursorIndex += text.length;
                    this.renderLine();
                }
        }
    }
}
