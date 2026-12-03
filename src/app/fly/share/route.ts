// Shares to the installed app are handled by the service worker (public/sw.js). If one reaches the server
// (the worker isn't running yet), nothing is stored here: send the user to the import screen.
export function POST(request: Request) {
  return Response.redirect(new URL("/fly", request.url), 303);
}
