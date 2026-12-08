/**
 * Public surface of the build tool.
 *
 * Applications normally use the `omniui` CLI, but the bundler is also usable
 * programmatically — that is how the framework's own tests exercise it, and how
 * you would wire OmniUI into an existing build (Vite, Metro, a Makefile).
 */
export { bundle, ModuleResolver } from './bundle.js';
export type { BundleOptions, BundleResult } from './bundle.js';
