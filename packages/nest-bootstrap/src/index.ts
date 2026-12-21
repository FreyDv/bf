// The app shell of a NestJS backend (ADR-008 item 7): main.ts calls bootstrap with its AppModule, which imports
// ShellModule next to the business modules.
export { bootstrap } from './bootstrap.js';
export { API_PREFIX, configureApp } from './configure-app.js';
export { ShellModule } from './shell.module.js';
export type { ShellOptions } from './shell.module.js';
