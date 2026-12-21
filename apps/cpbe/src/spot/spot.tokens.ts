// The ports and settings of the spot module, injected by token (DEP-4): the module wires the adapters to them.
export const SPOT_REPOSITORY = Symbol('SPOT_REPOSITORY');
export const SPOT_READ = Symbol('SPOT_READ');
export const SPOT_PHOTOS = Symbol('SPOT_PHOTOS');
export const SPOT_QR = Symbol('SPOT_QR');
/** The customer id of the administrator (`SPOT_ADMIN_CUSTOMER_ID`), or null when nobody is (Trust boundaries, G7). */
export const SPOT_ADMIN_ID = Symbol('SPOT_ADMIN_ID');
