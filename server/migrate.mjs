/**
 * Creates or updates the tables. `npm run migrate` changes the database for trying things out, whose address is in
 * .env.local. `npm run migrate production` changes the one of the published game.
 */
import { execFileSync } from 'node:child_process';
import { Client } from '@neondatabase/serverless';
import { applyMigrations } from './migrations.mjs';

const online = process.argv[2] === 'production';
let address;
if (online) {
  // Asked for when it is needed, so that its password never lies around in a file.
  address = execFileSync('neon connection-string --branch production --profile typeshoot', { shell: true, encoding: 'utf8' }).trim();
} else {
  try {
    process.loadEnvFile('.env.local');
  } catch {
    // Without the file, the address can also come from the environment.
  }
  address = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
}
if (!address) {
  console.error('DATABASE_URL is missing. `neon env pull` writes it into the file .env.local.');
  process.exit(1);
}
// Changing tables needs a direct connection, not the shared one the server uses.
const client = new Client(address.replace('-pooler.', '.'));
await client.connect();
try {
  const fresh = await applyMigrations({ run: (text) => client.query(text), rows: async (text) => (await client.query(text)).rows });
  console.log(`${online ? 'Published game' : 'For trying out'}: ${fresh.length > 0 ? `done, ${fresh.join(', ')}` : 'already up to date'}`);
} finally {
  await client.end();
}
