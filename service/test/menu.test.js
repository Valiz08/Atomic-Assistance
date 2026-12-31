const test = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/user');
const Record = require('../models/record');
const Chunk = require('../models/chuncks');
const { indexPdf, answerMenu, validateMenu, handoff } = require('../services/menu');
const { answer, currentHistory, receiveText, retrieve } = require('../services/ai');
const documents = require('../controllers/documents.controller');

const products = [
  { name: 'Margarita', ingredients: 'tomate, queso', priceCents: 850 },
  { name: 'Cuatro Quesos', ingredients: 'mozzarella, azul, gouda y parmesano', priceCents: 1050 },
  { name: 'Carbonara', ingredients: 'bacon, queso', priceCents: 1100 },
  { name: 'Especial', ingredients: '', priceCents: 1200 },
];

function restaurant(id, priceCents) {
  const menu = products.map(p => p.name === 'Carbonara' ? { ...p, priceCents } : p);
  return new User({ id, businessType: 'restaurante', activePdfId: 'v1', pdfs: [
    { id: 'v1', status: 'ready', products: menu },
    { id: 'v2', status: 'ready', pricesVerified: true, products: [{ ...products[2], priceCents: 1300 }] },
    { id: 'fallo', status: 'error' },
    { id: 'antigua' },
  ] });
}

test('Filtro estricto en céntimos, ingredientes y datos desconocidos', () => {
  const list = answerMenu(products, '¿Qué pizzas tenéis por menos de 12 €?', []);
  for (const product of products.slice(0, 3)) assert.ok(list.includes(product.name));
  assert.doesNotMatch(list, /Especial/);
  assert.match(answerMenu(products, '¿Cuál lleva bacon?', []), /^Carbonara/);
  assert.match(answerMenu(products, '¿Qué pizzas llevan bacon?', []), /^Carbonara/);
  assert.equal(answerMenu(products, '¿Queda Carbonara disponible?', []), handoff);
  assert.doesNotMatch(answerMenu(products, 'Menos de 10,50 €', []), /Cuatro Quesos/);
  assert.match(answerMenu(products, 'Hasta 10,50 €', []), /Cuatro Quesos/);
  assert.equal(answerMenu(products, '¿Qué ingredientes lleva la Especial?', []), handoff);
  assert.match(answerMenu(products, '¿Es apta la Carbonara para alérgicos?', []), /alérgenos|trazas/);
  assert.equal(answerMenu(products, '¿Hay disponibilidad de Margarita?', []), handoff);
  assert.equal(validateMenu([{ ...products[0], priceCents: 8.5 }]), false);
  assert.equal(validateMenu([...products, products[0]]), false);
});

test('El mismo número en dos negocios, cambio de carta y retirada sin recuperar precios antiguos', async () => {
  const a = restaurant('negocio-a', 1100);
  const b = restaurant('negocio-b', 1550);
  const query = user => answer({ user, text: '¿Cuánto cuesta la Carbonara?', history: [], contactId: '34600000000' });
  assert.match((await query(a)).reply, /11,00/);
  assert.match((await query(b)).reply, /15,50/);
  const previous = [{ from: 'assistant', text: 'Carbonara 11,00 €', pdfId: 'v1' }];
  a.activePdfId = 'v2';
  assert.deepEqual(currentHistory(previous, a.activePdfId), []);
  const next = await query(a);
  assert.match(next.reply, /13,00/);
  assert.doesNotMatch(next.reply, /11,00/);
  assert.equal(answerMenu(a.pdfs[1].products, '¿Cuánto cuesta?', []), handoff);
  assert.equal((await query(b)).reply.includes('15,50'), true);
  a.activePdfId = null;
  assert.equal((await query(a)).reply, handoff);
});

test('Solo se puede publicar una carta terminada y revisada por el restaurante', async t => {
  const user = restaurant('negocio', 1100);
  t.mock.method(User, 'findOne', async filter => filter.id === user.id ? user : null);
  const write = t.mock.method(User, 'updateOne', async (filter, update) => {
    assert.equal(filter.id, user.id);
    assert.deepEqual(filter.pdfs.$elemMatch, { id: 'v2', status: 'ready', pricesVerified: true });
    user.activePdfId = update.$set.activePdfId;
    return { matchedCount: 1 };
  });
  const publish = async (pdfId, reviewed, userId = user.id) => {
    const res = {
      status(code) { this.code = code; return this; },
      sendStatus(code) { this.code = code; },
      json() { this.code ??= 200; },
    };
    await documents.publish({ params: { userId, pdfId }, body: { reviewed } }, res);
    return res.code;
  };
  assert.equal(await publish('v2', true, 'otro'), 404);
  assert.equal(await publish('fallo', true), 409);
  assert.equal(await publish('antigua', true), 409);
  assert.equal(await publish('v2', false), 400);
  assert.equal(write.mock.callCount(), 0);
  assert.equal(user.activePdfId, 'v1');
  const { describePdf: menuState } = require('../services/menu');
  user.pdfs[1].pricesVerified = undefined;
  assert.equal(menuState(user.pdfs[1], user.activePdfId, user.businessType).status, 'legacy');
  assert.equal(await publish('v2', true), 409);
  user.pdfs[1].pricesVerified = true;
  assert.equal(await publish('v2', true), 200);
  assert.equal(user.activePdfId, 'v2');
});

test('El historial se limita al negocio, contacto y versión. No duplica la pregunta actual', async t => {
  const user = restaurant('casa', 1100);
  t.mock.method(Record, 'findOne', () => ({ select: () => ({ lean: async () => ({ aiPaused: false }) }) }));
  t.mock.method(Record, 'findOneAndUpdate', async (key, update, options) => {
    assert.deepEqual(key, { clientId: user.id, userId: 'cliente' });
    assert.equal(options.returnDocument, 'before');
    assert.equal(update.$push.messages.pdfId, 'v1');
    return { messages: [{ pdfId: 'v1', from: 'assistant', text: 'Carbonara · 11,00 €' }] };
  });
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => user }) }));
  const result = await receiveText(user, 'cliente', '¿Cuánto cuesta?');
  assert.match(result.reply, /11,00/);
  const history = currentHistory([{ from: 'assistant', text: 'antiguo' }, { from: 'user', text: 'hola', pdfId: 'v1' }], 'v1');
  assert.deepEqual(history, [{ role: 'user', content: 'hola' }]);
});

test('La búsqueda de fragmentos incluye siempre negocio y versión', async t => {
  t.mock.method(Chunk, 'find', filter => {
    assert.deepEqual(filter, { userId: 'casa', pdfId: 'v2' });
    return { lean: async () => [{ text: 'Datos actuales', embedding: [1, 0] }] };
  });
  const client = { embeddings: { create: async () => ({ data: [{ embedding: [1, 0] }] }) } };
  assert.equal(await retrieve('casa', 'v2', 'consulta', client), 'Datos actuales');
});

// PDF de texto con una sola página. Solo se simulan las llamadas externas.
function samplePdf() {
  const stream = 'BT /F1 14 Tf 50 720 Td (Carbonara - bacon, queso - 11,00 EUR) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
  }
  const start = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n';
  for (const offset of offsets) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(pdf + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
}

test('PDF con texto real, extracción de carta y rechazo de índices incompletos', async () => {
  const client = {
    chat: { completions: { create: async ({ messages }) => {
      assert.match(messages.at(-1).content, /Carbonara.+11,00/);
      const content = JSON.stringify({ products: [products[2]] });
      return { choices: [{ message: { content } }] };
    } } },
    embeddings: { create: async ({ input }) => ({ data: input.map(() => ({ embedding: [1, 0] })) }) },
  };
  const parse = client.chat.completions.create;
  client.chat.completions.create = async () => ({ choices: [{ message: {
    content: JSON.stringify({ products: [{ ...products[2], priceCents: 9900 }] }),
  } }] });
  await assert.rejects(indexPdf(samplePdf(), true, client), /precios/);
  client.chat.completions.create = parse;
  const indexed = await indexPdf(samplePdf(), true, client);
  assert.deepEqual(indexed.products, [products[2]]);
  assert.match(indexed.chunks[0].text, /Carbonara/);
  client.embeddings.create = async () => ({ data: [] });
  await assert.rejects(indexPdf(samplePdf(), true, client));
});

test('Una subida fallida y su reintento conservan la carta publicada hasta revisión', async t => {
  t.mock.method(console, 'error', () => {});
  const menu = require('../services/menu');
  const ftp = require('../services/ftp');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const user = restaurant('prueba-' + Date.now(), 1100);
  const buffer = samplePdf();
  let resolveStatus;
  const waitForStatus = () => new Promise(resolve => { resolveStatus = resolve; });
  t.mock.method(ftp, 'subirArchivoSFTP', async () => {});
  t.mock.method(User.collection, 'findOneAndUpdate', async (filter, update) => {
    assert.equal(filter.id, user.id);
    user.pdfs.push(update.$push.pdfs);
    return user.toObject();
  });
  t.mock.method(User.collection, 'findOne', async filter => {
    assert.equal(filter.id, user.id);
    return user.toObject();
  });
  t.mock.method(User.collection, 'updateOne', async (filter, update) => {
    const current = user.pdfs.at(-1);
    assert.equal(filter.pdfs.$elemMatch.id, current.id);
    if (update.$set['pdfs.$.status'] === 'processing') {
      current.status = 'processing';
      current.startedAt = update.$set['pdfs.$.startedAt'];
      return { matchedCount: 1 };
    }
    assert.equal(filter.pdfs.$elemMatch.status, 'processing');
    current.status = update.$set['pdfs.$.status'];
    current.pricesVerified = update.$set['pdfs.$.pricesVerified'];
    resolveStatus(current.status);
    return { matchedCount: 1 };
  });
  t.mock.method(Chunk.collection, 'deleteMany', async () => ({ deletedCount: 0 }));
  t.mock.method(Chunk.collection, 'insertMany', async rows => {
    assert.equal(rows[0].userId, user.id);
    assert.equal(rows[0].pdfId, user.pdfs.at(-1).id);
    return { insertedCount: rows.length, insertedIds: rows.map(row => row._id) };
  });
  const index = t.mock.method(menu, 'indexPdf', async () => { throw new Error('fallo simulado'); });
  const response = {
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; },
    sendStatus(code) { this.code = code; },
  };
  const failed = waitForStatus();
  await documents.uploadFile({ identity: { id: user.id }, file: { buffer, originalname: 'pizza.pdf' } }, response);
  assert.equal(response.code, 202);
  const { pdfId } = response.data;
  t.after(() => fs.rm(path.join(__dirname, '../uploads', user.id + '_' + pdfId + '.pdf'), { force: true }));
  assert.equal(await failed, 'error');
  assert.equal(user.activePdfId, 'v1');
  index.mock.mockImplementation(async () => ({
    products, chunks: [{ chunkId: 0, text: 'Carta', embedding: [1, 0] }],
  }));
  const ready = waitForStatus();
  await documents.retry({ params: { userId: user.id, pdfId } }, response);
  assert.equal(response.code, 202);
  assert.equal(await ready, 'ready');
  assert.equal(user.pdfs.at(-1).pricesVerified, true);
  assert.equal(user.activePdfId, 'v1');
});

test('Documentos anteriores, procesamiento interrumpido y eliminación de la versión activa', async t => {
  const { describePdf } = require('../services/menu');
  const user = restaurant('casa', 1100);
  const business = user.businessType;
  assert.equal(describePdf({ id: 'legacy' }, null, business).status, 'legacy');
  const interrupted = describePdf({ id: 'nuevo', status: 'processing', startedAt: new Date(0) }, 'v1', business);
  assert.equal(interrupted.status, 'error');
  assert.equal(interrupted.active, false);
  assert.equal(describePdf(user.pdfs[0], user.activePdfId, business).active, true);
  t.mock.method(User, 'findOne', async () => user);
  const filter = { userId: user.id, pdfId: user.activePdfId };
  t.mock.method(User.collection, 'updateOne', async (owner, pipeline) => {
    assert.deepEqual(owner, { id: user.id, 'pdfs.id': filter.pdfId });
    const condition = pipeline[0].$set.activePdfId.$cond;
    assert.deepEqual(condition, [{ $eq: ['$activePdfId', { $literal: filter.pdfId }] }, null, '$activePdfId']);
    return { matchedCount: 1 };
  });
  t.mock.method(Chunk.collection, 'deleteMany', async query => {
    assert.deepEqual(query, filter);
    return { deletedCount: 1 };
  });
  const fs = require('node:fs/promises');
  t.mock.method(fs, 'rm', async () => {});
  await documents.deletePdf({ params: filter }, { sendStatus: code => assert.equal(code, 204) });
});

test('Un cambio de versión durante la consulta impide enviar el importe anterior', async t => {
  const user = restaurant('local', 1100);
  t.mock.method(Record, 'findOne', () => ({ select: () => ({ lean: async () => ({ aiPaused: false }) }) }));
  t.mock.method(Record, 'findOneAndUpdate', async () => null);
  t.mock.method(User, 'findOne', () => ({
    select: () => ({ lean: async () => ({ activePdfId: 'v2', ia: true }) }),
  }));
  const result = await receiveText(user, 'persona', 'Precio de la Carbonara');
  assert.equal(result.pdfId, 'v2');
  assert.doesNotMatch(result.reply, /11,00|13,00/);
});

test('Cada precio debe estar ligado a una única fila. No se admiten omisiones ni intercambios', () => {
  const { verifyPrices } = require('../services/menu');
  const rows = ['Margarita · 8,50 EUR', 'Carbonara · 11,00 €'];
  const valid = [products[0], products[2]];
  assert.doesNotThrow(() => verifyPrices(rows.join('\n'), valid));
  assert.doesNotThrow(() => verifyPrices(rows.join('; '), [...valid].reverse()));
  assert.throws(() => verifyPrices(rows.join('\n'), [products[0]]), /Carbonara/);
  assert.throws(() => verifyPrices(rows.join('\n'), [products[0], products[2]].map((p, i) => ({
    ...p, priceCents: valid[1 - i].priceCents,
  }))), /Margarita/);
  assert.throws(() => verifyPrices(rows.join('  '), valid), /misma/);
  assert.throws(() => verifyPrices(rows[0] + '\n' + rows[0], [products[0]]));
  assert.throws(() => verifyPrices('Margarita con tomate\n8,50 €', [products[0]]));
});

test('Los filtros por importe en palabras mantienen el límite y piden precisión si hay ambigüedad', () => {
  const query = text => answerMenu(products, text);
  for (const limit of ['once euros', '11 euros', '11,00 €', 'once coma cero euros']) {
    const list = query('¿Qué pizzas tenéis por menos de ' + limit + '?');
    assert.match(list, /Margarita/);
    assert.match(list, /Cuatro Quesos/);
    assert.doesNotMatch(list, /Carbonara|Especial/);
  }
  assert.equal(query('Pizzas con menos de once euros'), query('Pizzas por menos de once euros'));
  assert.match(query('Hasta once euros'), /Carbonara/);
  assert.match(query('Menos de diez coma cincuenta euros'), /Margarita/);
  assert.doesNotMatch(query('Menos de diez coma cincuenta euros'), /Cuatro Quesos/);
  assert.match(query('¿Pizzas por menos de doce euros con bacon?'), /Carbonara/);
  for (const q of ['¿Qué pizzas cuestan menos de un montón?', 'Pizzas por debajo de 10,505 €',
    'Pizzas entre ocho y once euros', 'Pizzas por menos de once euros y más de nueve',
    '¿Qué pizzas cuestan menos de doce euros y medio?', 'Pizzas de hasta 11,00 euros y cincuenta céntimos']) {
    assert.doesNotMatch(query(q), /Margarita|Carbonara|Cuatro Quesos|Especial/);
  }
});

test('Las consultas alimentarias y los costes externos tienen prioridad sobre el nombre del producto', () => {
  for (const q of ['¿Puedo comer la Carbonara si soy celíaco?', 'Soy celiaca, ¿qué pizzas tenéis?',
    '¿Hay trazas en la Margarita?', 'Soy alérgica al huevo, ¿qué lleva la Carbonara?',
    '¿La Carbonara es apta para una persona con celiaquía?', '¿Qué pizzas son sin gluten por menos de once euros?']) {
    const reply = answerMenu(products, q);
    assert.match(reply, /trazas/);
    assert.match(reply, /persona/);
    assert.doesNotMatch(reply, /€/);
  }
  assert.equal(answerMenu(products, '¿Cuánto cuesta el envío de la Carbonara?'), handoff);
  assert.equal(answerMenu(products, '¿Está la Carbonara en oferta?'), handoff);
});

test('Una pausa o una pausa seguida de reanudación cancela la respuesta en curso', async t => {
  const user = restaurant('chat', 1100);
  t.mock.method(Record, 'findOneAndUpdate', async () => ({ aiPaused: false, messages: [] }));
  t.mock.method(User, 'findOne', () => ({ select: () => ({ lean: async () => user }) }));
  let chat = { aiPaused: true, automationRevision: 1 };
  t.mock.method(Record, 'findOne', () => ({ select: () => ({ lean: async () => chat }) }));
  const ask = () => receiveText(user, 'persona', 'Precio de la Carbonara');
  assert.equal((await ask()).reply, null);
  chat = { aiPaused: false, automationRevision: 2 };
  assert.equal((await ask()).reply, null);
});

test('Un taller puede conversar con documentos antiguos o sin un índice publicado', async t => {
  const calls = [];
  t.mock.method(Chunk, 'find', () => ({ lean: async () => [] }));
  const client = {
    chat: { completions: { create: async request => {
      calls.push(request);
      const text = request.messages.at(-1).content;
      return { choices: [{ message: { content: text === 'Hola?' ? 'Hola, ¿en qué puedo ayudarte?' : 'Todavía no tengo un catálogo confirmado. ¿Qué producto buscas?' } }] };
    } } },
    embeddings: { create: async () => { throw new Error('No debe consultar embeddings sin fragmentos'); } },
  };
  const versions = [
    { activePdfId: null, pdfs: [{ id: 'antiguo', name: 'Documento anterior' }] },
    { activePdfId: null, pdfs: [] },
    { activePdfId: 'actual', pdfs: [{ id: 'actual', status: 'ready' }] },
  ];
  for (const version of versions) {
    const user = { id: 'taller', businessType: 'taller', ...version };
    const hello = await answer({ user, text: 'Hola?', history: [], contactId: 'panel', client });
    assert.match(hello.reply, /Hola/);
    const products = await answer({ user, text: '¿Qué productos vendéis?', history: [], contactId: 'panel', client });
    assert.match(products.reply, /catálogo confirmado/);
    assert.match(calls.at(-1).messages[0].content, /No inventes productos/);
  }
  assert.equal(calls.length, 6);
});
