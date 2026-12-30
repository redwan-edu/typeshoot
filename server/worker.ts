import { neon } from '@neondatabase/serverless';
import { handle } from './api';
import { openDoor } from './door';

/** The server as it runs on Cloudflare, with the database and the accounts at Neon. Cloudflare sends the files of the game itself. */
export default {
  fetch(request, env) {
    const sql = neon(env.DATABASE_URL);
    return handle(request, {
      db: (...queries) => sql.transaction(queries.map(([text, values]) => sql.query(text, values))),
      door: openDoor(env),
      allow: async (who, what) => (await (what === 'account' ? env.ACCOUNT_LIMIT : env.LIMIT).limit({ key: who })).success,
    });
  },
} satisfies ExportedHandler<Env>;
