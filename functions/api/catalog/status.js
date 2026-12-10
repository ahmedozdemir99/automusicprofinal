export async function onRequestGet({ env }) {
  let databaseConnected = false;
  if (env.CATALOG_DB) {
    try {
      await env.CATALOG_DB.prepare("SELECT content_id FROM catalog_tracks LIMIT 1").first();
      databaseConnected = true;
    } catch {
      databaseConnected = false;
    }
  }
  return Response.json(
    {
      databaseConnected,
      quranApiConnected: true,
      internetArchiveConnected: true,
      audiusConnected: true,
      wikimediaConnected: true,
      jamendoConfigured: Boolean(env.JAMENDO_CLIENT_ID),
      localArchiveReady: true,
      openCatalogAvailable: true,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
