const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

if (!isMainThread) {
  (async () => {
    const buffer = Buffer.from(workerData.buffer);
    let text;
    if (workerData.extension === '.pdf') {
      const result = await require('pdf-parse')(Uint8Array.from(buffer), { max: 150 });
      if (result.numpages > 150) throw new Error('Demasiadas páginas');
      text = result.text;
    } else {
      text = (await require('mammoth').extractRawText({ buffer }, { externalFileAccess: false })).value;
    }
    if (text.length > 120000) throw new Error('El documento es demasiado largo. Reduce su contenido.');
    parentPort.postMessage({ text });
  })().catch(() => parentPort.postMessage({ error: 'El documento no se pudo leer o supera los límites de procesamiento.' }));
} else {
  let running = 0;
  const queue = [];
  function drain() {
    while (running < 2 && queue.length) {
      const { buffer, extension, resolve, reject } = queue.shift();
      running++;
      const worker = new Worker(__filename, {
        workerData: { buffer, extension },
        resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 },
      });
      let done = false;
      const finish = (error, text) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        worker.terminate().finally(() => { running--; drain(); });
        if (error) reject(new Error('El documento no se pudo leer o supera los límites de procesamiento.'));
        else resolve(text);
      };
      const timer = setTimeout(() => finish(true), 30000);
      worker.once('message', data => finish(data.error, data.text));
      worker.once('error', () => finish(true));
      worker.once('exit', () => { if (!done) finish(true); });
    }
  }
  module.exports = (buffer, extension) => new Promise((resolve, reject) => {
    if (queue.length >= 10) return reject(new Error('El documento no se pudo procesar: hay demasiados documentos pendientes. Reinténtalo más tarde.'));
    queue.push({ buffer, extension, resolve, reject });
    drain();
  });
}
