import { neon } from '@neondatabase/serverless';
import { handle } from './api';

/** The server as it runs on Cloudflare, with the Neon database behind it. */
export default {
  fetch(request, env) {
    const sql = neon(env.DATABASE_URL);
    return handle(request, {
      db: (...queries) => sql.transaction(queries.map(([text, values]) => sql.query(text, values))),
      allow: async (who) => (await env.LIMIT.limit({ key: who })).success,
    });
  },
} satisfies ExportedHandler<Env>;
