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
    const nativeName = `${layerName}_latest`;
    const getRes = await gs(
      `/rest/workspaces/ggnr/datastores/postgres_layer/featuretypes/${layerName}.json`
    );
    if (!getRes.ok) {
      console.log(`${layerName}: GET ${getRes.status}`);
      continue;
    }
    const json = (await getRes.json()) as { featureType?: Record<string, unknown> };
    const ft = json.featureType;
    if (!ft) {
      console.log(`${layerName}: parse fail`);
      continue;
    }
    ft.nativeName = nativeName;
    ft.srs = 'EPSG:5181';
    ft.projectionPolicy = 'FORCE_DECLARED';
    delete ft.nativeCRS;
    const nativeBox = ft.nativeBoundingBox as { crs?: unknown } | undefined;
    if (nativeBox) nativeBox.crs = 'EPSG:5181';
    const putRes = await gs(
      `/rest/workspaces/ggnr/datastores/postgres_layer/featuretypes/${layerName}.json?recalculate=nativebbox,latlonbbox`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featureType: ft }),
      }
    );
    console.log(`${layerName}: PUT ${putRes.status}`);
    if (!putRes.ok) console.log(await putRes.text());
  }

  for (const layerName of tables) {
    const getRes = await gs(
      `/rest/workspaces/ggnr/datastores/postgres_layer/featuretypes/${layerName}.json`
    );
    const json = (await getRes.json()) as {
      featureType?: {
        nativeName?: string;
        srs?: string;
        nativeBoundingBox?: { crs?: unknown; minx?: number; maxx?: number };
        latLonBoundingBox?: { minx?: number; maxx?: number; miny?: number; maxy?: number };
      };
    };
    const ft = json.featureType;
    console.log(
      JSON.stringify({
        layerName,
        nativeName: ft?.nativeName,
        srs: ft?.srs,
        nativeCrs: ft?.nativeBoundingBox?.crs,
        nativeX: [ft?.nativeBoundingBox?.minx, ft?.nativeBoundingBox?.maxx],
        latlon: ft?.latLonBoundingBox,
      })
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
