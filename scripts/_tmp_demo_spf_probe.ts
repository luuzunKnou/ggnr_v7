import pg from 'pg';

const tables = ['spf_creek', 'spf_bridge', 'spf_intake', 'spf_village', 'spf_farm', 'spf_drop'];

async function main() {
  const c = new pg.Client({
    host: '192.168.126.59',
    port: 5433,
    database: 'build_uj',
    user: 'build_uj',
    password: 'build_uj',
  });
  await c.connect();
  const names = tables.flatMap((t) => [t, `${t}_latest`]);
  const meta = await c.query(
    `SELECT f_table_name, srid, type
     FROM geometry_columns
     WHERE f_table_schema = 'layer'
       AND f_table_name = ANY($1::text[])
       AND f_geometry_column = 'geom'
     ORDER BY f_table_name`,
    [names]
  );
  console.log(JSON.stringify({ catalog: meta.rows }, null, 2));
  for (const t of tables) {
    const r = await c.query(
      `SELECT COUNT(*)::int AS n, MIN(ST_SRID(geom)) AS srid FROM layer.${t}`
    );
    console.log(t, r.rows[0]);
  }
  const farm = await c.query(
    `SELECT sisul_name,
            ST_SRID(geom) AS srid,
            ST_AsText(ST_PointOnSurface(geom)) AS pt,
            ST_X(ST_Transform(ST_SetSRID(ST_PointOnSurface(geom), ST_SRID(geom)), 4326)) AS lon_as_declared,
            ST_Y(ST_Transform(ST_SetSRID(ST_PointOnSurface(geom), ST_SRID(geom)), 4326)) AS lat_as_declared,
            ST_X(ST_Transform(ST_SetSRID(ST_PointOnSurface(geom), 5187), 4326)) AS lon_as_5187,
            ST_Y(ST_Transform(ST_SetSRID(ST_PointOnSurface(geom), 5187), 4326)) AS lat_as_5187
     FROM layer.spf_farm
     WHERE sisul_name LIKE $1
     LIMIT 1`,
    ['%갈면리_농로_015%']
  );
  console.log(JSON.stringify({ farm: farm.rows[0] }, null, 2));
  await c.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
