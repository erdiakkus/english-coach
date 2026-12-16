/* Prints every text the app speaks, with its file key, as JSON for tools/make-audio.py.
   Usage: node tools/audio-texts.js > texts.json */
var C = require('../js/content.js');
var groups = C.audioGroups(), seen = {}, items = [];
Object.keys(groups).forEach(function (g) {
  groups[g].forEach(function (text) {
    var key = C.audioKey(text);
    if (seen[key] && seen[key] !== text) throw new Error('Audio key collision: "' + seen[key] + '" and "' + text + '"');
    if (!seen[key]) { seen[key] = text; items.push({ key: key, text: text }); }
  });
});
process.stdout.write(JSON.stringify(items));
