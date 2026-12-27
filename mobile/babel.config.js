const path = require('path');

const CORE = path.resolve(__dirname, '../core') + path.sep;

// The shared maths in ../core runs on the UI and worker threads here, so the app needs no copies of
// it. Marking the file is all the worklets plugin (part of babel-preset-expo) needs, and leaves
// core/ as plain JS. api.js, sightings.js and signal.js only ever run on the JS thread.
const JS_ONLY = new Set(['api.js', 'sightings.js', 'signal.js', 'tracker.js', 'collection.js', 'sky-conditions.js', 'tonight.js']);
const coreWorklets = ({ types: t }) => ({
  name: 'core-worklets',
  visitor: {
    Program(program, { filename = '' }) {
      if (filename.startsWith(CORE) && !JS_ONLY.has(path.basename(filename))) {
        program.node.directives.unshift(t.directive(t.directiveLiteral('worklet')));
      }
    },
  },
});

module.exports = (api) => {
  api.cache(true);
  return { presets: ['babel-preset-expo'], plugins: [coreWorklets] };
};
