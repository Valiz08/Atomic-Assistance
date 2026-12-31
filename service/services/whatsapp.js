const axios = require('axios');

function providerFor(user) {
  return user?.whatsappProvider || (user?.whatsappPhoneNumberId && user?.whatsappToken ? 'meta' : 'web');
}

function graphVersion() {
  const version = process.env.META_GRAPH_VERSION || 'v27.0';
  if (!/^v\d+\.\d+$/.test(version)) throw new Error('META_GRAPH_VERSION inválida');
  return version;
}

function canSend(user) {
  if (!user || ['suspended', 'deleted'].includes(user.accountStatus)) return false;
  const provider = providerFor(user);
  if (provider === 'web') return user.whatsappWebEnabled === true && require('./whatsappWeb').status(user.id).state === 'ready';
  return provider === 'meta' && !!user.whatsappPhoneNumberId && !!user.whatsappToken;
}

async function sendWhatsAppMessage(user, to, text, options = {}) {
  if (['suspended', 'deleted'].includes(user?.accountStatus)) throw new Error('Cuenta inactiva');
  const provider = providerFor(user);
  if (provider === 'web') return require('./whatsappWeb').send(user, to, text);
  if (provider !== 'meta' || !user.whatsappPhoneNumberId || !user.whatsappToken) {
    throw Object.assign(new Error('WhatsApp sin configurar'), { status: 409 });
  }
  let message = { type: 'text', text: { body: text } };
  if (options.notification && user.whatsappNotificationTemplate) {
    message = {
      type: 'template',
      template: {
        name: user.whatsappNotificationTemplate,
        language: { code: user.whatsappTemplateLanguage || 'es' },
        components: [{ type: 'body', parameters: [{ type: 'text', text }] }],
      },
    };
  }
  const response = await axios.post(
    'https://graph.facebook.com/' + graphVersion() + '/' + encodeURIComponent(user.whatsappPhoneNumberId) + '/messages',
    { messaging_product: 'whatsapp', to, ...message },
    { timeout: 15000, headers: { Authorization: 'Bearer ' + user.whatsappToken } }
  );
  const id = response.data?.messages?.[0]?.id;
  if (!id) throw new Error('WhatsApp no confirmó la aceptación del mensaje');
  return id;
}

async function checkMeta(user) {
  if (!user.whatsappPhoneNumberId || !user.whatsappToken) {
    throw Object.assign(new Error('Añade el identificador de número y el token de Meta.'), { status: 400 });
  }
  const response = await axios.get(
    'https://graph.facebook.com/' + graphVersion() + '/' + encodeURIComponent(user.whatsappPhoneNumberId),
    { params: { fields: 'id' }, timeout: 15000, headers: { Authorization: 'Bearer ' + user.whatsappToken } }
  );
  if (response.data?.id !== user.whatsappPhoneNumberId) throw new Error('Meta devolvió otro identificador de número');
}

module.exports = { providerFor, graphVersion, canSend, sendWhatsAppMessage, checkMeta };
