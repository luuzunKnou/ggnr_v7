const BASE = 'http://192.168.126.59:8090/geoserver';
const AUTH = `Basic ${Buffer.from('admin:geoserver', 'utf8').toString('base64')}`;
const tables = ['spf_creek', 'spf_bridge', 'spf_intake', 'spf_village', 'spf_farm', 'spf_drop'];

async function gs(path: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    Authorization: AUTH,
    Accept: 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  return fetch(`${BASE}${path}`, { ...init, headers });
}

async function main() {
  for (const layerName of tables) {
    const getRes = await gs(
      `/rest/workspaces/ggnr/datastores/postgres_layer/featuretypes/${layerName}.json`
    );
    const json = (await getRes.json()) as { featureType?: Record<string, unknown> };
    const ft = json.featureType;
    if (!ft) {
      console.log(`${layerName}: parse fail`);
      continue;
    }
    ft.srs = 'EPSG:5181';
    ft.projectionPolicy = 'FORCE_DECLARED';
    delete ft.nativeCRS;
    const nativeBox = ft.nativeBoundingBox as Record<string, unknown> | undefined;
    if (nativeBox) nativeBox.crs = 'EPSG:5181';
    const latlon = ft.latLonBoundingBox as Record<string, unknown> | undefined;
    if (latlon) latlon.crs = 'EPSG:4326';
    const putRes = await gs(
      `/rest/workspaces/ggnr/datastores/postgres_layer/featuretypes/${layerName}.json?recalculate=nativebbox,latlonbbox`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featureType: ft }),
      }
    );
    console.log(`${layerName}: PUT ${putRes.status}`);
    const again = await gs(
      `/rest/workspaces/ggnr/datastores/postgres_layer/featuretypes/${layerName}.json`
    );
    const ft2 = ((await again.json()) as { featureType?: Record<string, unknown> }).featureType;
    const box = ft2?.nativeBoundingBox as { crs?: unknown; minx?: number; maxx?: number } | undefined;
    console.log(
      JSON.stringify({
        layerName,
        srs: ft2?.srs,
        nativeCrs: box?.crs,
        nativeX: [box?.minx, box?.maxx],
        latlon: ft2?.latLonBoundingBox,
      })
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
