const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The maths shared with the web app, and its star and geoid tables.
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, '../core')];
config.resolver.assetExts.push('bin');
// A file in ../core must find Babel's helpers here, never in the web app's node_modules.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
