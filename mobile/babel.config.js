const path = require('path');

const CORE = path.resolve(__dirname, '../core') + path.sep;

// The shared maths in ../core runs on the UI and worker threads here, so the app needs no copies of
// it. Marking the file is all the worklets plugin (part of babel-preset-expo) needs, and leaves
// core/ as plain JS. Only the files that do run there: a worklet takes what it uses along when it is
// defined, so a file may not use a const further down in it (loading it then throws at once).
const WORKLETS = new Set(['projection', 'view', 'astro', 'sky-color', 'sun', 'theme', 'horizon-build', 'elevation', 'horizon', 'terrarium', 'near-field', 'mercator'].map((f) => `${f}.js`));
const coreWorklets = ({ types: t }) => ({
  name: 'core-worklets',
  visitor: {
    Program(program, { filename = '' }) {
      if (filename.startsWith(CORE) && WORKLETS.has(path.basename(filename))) {
        program.node.directives.unshift(t.directive(t.directiveLiteral('worklet')));
      }
    },
  },
});

module.exports = (api) => {
  api.cache(true);
  return { presets: ['babel-preset-expo'], plugins: [coreWorklets] };
};
module.exports.WORKLETS = WORKLETS; // src/worklets.test.ts
