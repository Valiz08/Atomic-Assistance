const Client = require('ssh2-sftp-client');
const path = require('node:path').posix;

async function subirArchivoSFTP(buffer, documentId, extension = '.pdf') {
  if (process.env.SFTP_BACKUP_ENABLED !== 'true') return false;
  const root = process.env.SFTP_REMOTE_DIR;
  const fingerprint = process.env.SFTP_HOST_FINGERPRINT;
  if (!root || !root.startsWith('/') || root === '/' || !/^[a-f0-9]{64}$/i.test(fingerprint || '')) throw new Error('Configura el destino privado y la identidad del servidor SFTP.');
  if (!/^[a-z0-9_-]+$/i.test(documentId) || !['.pdf', '.docx', '.txt', '.md'].includes(extension)) throw new Error('Identificador de documento inválido.');
  const client = new Client();
  try {
    await client.connect({
      host: process.env.SERVER_HOST?.trim(), port: 22,
      username: process.env.SERVER_USER?.trim(), password: process.env.SERVER_PASS,
      hostHash: 'sha256', hostVerifier: actual => actual.toLowerCase() === fingerprint.toLowerCase(),
      readyTimeout: 15000,
    });
    const directory = path.join(root, documentId);
    await client.mkdir(directory, true);
    await client.put(buffer, path.join(directory, documentId + extension));
    return true;
  } finally { await client.end(); }
}
module.exports = { subirArchivoSFTP };
