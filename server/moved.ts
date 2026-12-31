/**
 * All that is left at the old address, typeshoot.doddlesoft.workers.dev: it sends everybody on to the new one.
 * Published on its own with `npm run deploy:moved`.
 */
const HOME = 'https://typeshooter.doddlesoft.workers.dev';

export default {
  fetch(request: Request): Response {
    const { pathname, search } = new URL(request.url);
    // For good, but browsers ask again after an hour, so this can still be changed.
    return new Response(null, { status: 301, headers: { location: `${HOME}${pathname}${search}`, 'cache-control': 'public, max-age=3600' } });
  },
};
