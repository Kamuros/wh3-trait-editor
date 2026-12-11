/* Same parser and verified writer as the UI; each task owns disposable memory. */
self.window = self;
importScripts('game-data.js?v=112','localisation.js?v=112','lzma.js?v=112','esf.js?v=112','inventory.js?v=112','savefile.js?v=112');
self.onmessage = async ({data}) => {
  const progress = async (...args) => self.postMessage({progress:args});
  try {
    const model = await TwSave.load(data.bytes,progress);
    if (data.action === 'load') { self.postMessage({result:model}); return; }
    if (data.action !== 'export') throw Error('Unknown background task.');
    const edits = new Map(data.edits.map(([id,key]) => [model.characters.find(c=>c.id===id),key])), additions = new Map(data.additions);
    const out = await TwSave.build(model,edits,progress,additions);
    const problems = await TwSave.verify(out,model,edits,progress,additions);
    if (problems.length) throw Error(problems.slice(0,3).join('; '));
    self.postMessage({result:out},[out.buffer]);
  } catch(e) { self.postMessage({error:e.message}); }
};
