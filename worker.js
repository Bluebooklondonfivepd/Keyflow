export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/catalog") return env.ASSETS.fetch(request);
    const term = url.searchParams.get("term")?.trim();
    if (request.method !== "GET" || !term || term.length > 100) {
      return Response.json({error:"Enter a song, artist or album."},{status:400});
    }
    const query = new URLSearchParams({term, media:"music", entity:"song", limit:String(Math.min(75, Math.max(1, Number(url.searchParams.get("limit")) || 25))), country:"US"});
    try {
      const response = await fetch("https://itunes.apple.com/search?" + query, {
        headers:{Accept:"application/json"},
        signal:AbortSignal.timeout(4000),
        cf:{cacheEverything:true,cacheTtlByStatus:{"200":300,"201-599":-1}}
      });
      if (!response.ok) {
        console.warn("Apple catalog upstream status", response.status);
        return Response.json({error:"Apple’s catalog is temporarily unavailable."},{status:502});
      }
      return Response.json(await response.json(), {headers:{"Cache-Control":"public, max-age=300"}});
    } catch {
      return Response.json({error:"Could not reach Apple’s catalog."},{status:502});
    }
  }
};
