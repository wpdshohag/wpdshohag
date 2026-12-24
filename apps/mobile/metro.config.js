const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
// The rules for money, offline sales and wording are the browser's own files. They import no package.
config.watchFolders = [path.resolve(__dirname, "../web/lib")];
module.exports = config;
