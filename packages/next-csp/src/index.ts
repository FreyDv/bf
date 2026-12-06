// The Content-Security-Policy of every frontend (ADR-011): the proxy that sets a per-request nonce, and the root
// document that makes every page render per request so the nonce reaches it.
export { proxy } from './proxy.js';
export { RootDocument } from './root-document.js';
