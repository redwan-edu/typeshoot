import { handle, type Row } from './api';
import { openDoor } from './door';

/** The server as it runs on Cloudflare, with its database D1 next to it and the accounts at Clerk. Cloudflare sends the files of the game itself. */
export default {
  fetch(request, env) {
    return handle(request, {
      db: async (...queries) => (await env.DB.batch<Row>(queries.map(([text, values]) => env.DB.prepare(text).bind(...values)))).map(({ results }) => results),
      door: openDoor(env),
      allow: async (who) => (await env.LIMIT.limit({ key: who })).success,
    });
  },
} satisfies ExportedHandler<Env>;
