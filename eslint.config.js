import js from '@eslint/js';
import globals from 'globals';

export default [
    js.configs.recommended,
    { files: ['scripts/**/*.js'], languageOptions: { globals: globals.browser } },
    { files: ['tests/**/*.js'], languageOptions: { globals: globals.node } }
];
