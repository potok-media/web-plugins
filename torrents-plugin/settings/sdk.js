// Re-exports for the settings UI. Imported by settings/ui.js so callers depend
// on a single stable path instead of PotokSDK directly.
import { PotokSDK } from 'potok-sdk';

export const components = PotokSDK.ui.components;

/** @type {(id: string, css: string) => void} */
export const injectHostCss = PotokSDK.ui.injectHostCss;
