/// <reference types="vite/client" />

/**
 * D191. Replaced at build time by a literal: true in development and in `vite build --mode inspector`,
 * false in every other build, where all code behind it is removed from the bundle.
 */
declare const __INSPECTOR__: boolean
