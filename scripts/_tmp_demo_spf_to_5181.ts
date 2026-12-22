import pg from 'pg';

const tables: { table: string; geom: string }[] = [
  { table: 'spf_creek', geom: 'LineString' },
  { table: 'spf_bridge', geom: 'Point' },
  { table: 'spf_intake', geom: 'Point' },
  { table: 'spf_village', geom: 'LineString' },
  { table: 'spf_farm', geom: 'LineString' },
  { table: 'spf_drop', geom: 'Point' },
];

async function main() {
  const c = new pg.Client({
    host: '192.168.126.59',
    port: 5433,
    database: 'build_uj',
    user: 'build_uj',
    password: 'build_uj',
  });
  await c.connect();
  await c.query('BEGIN');
  try {
    for (const spec of tables) {
      const meta = await c.query(
        `SELECT srid, type
         FROM geometry_columns
         WHERE f_table_schema = 'layer'
           AND f_table_name = $1
           AND f_geometry_column = 'geom'
         LIMIT 1`,
        [spec.table]
      );
      const srid = Number(meta.rows[0]?.srid);
      if (srid === 5181) {
        console.log(`${spec.table}: already 5181`);
        continue;
      }
      const sourceSrid = Number.isFinite(srid) && srid > 0 ? Math.floor(srid) : 5187;
      const rawType = String(meta.rows[0]?.type ?? spec.geom).trim().toUpperCase();
      const geomType =
        rawType === 'POINT'
          ? 'Point'
          : rawType === 'LINESTRING'
            ? 'LineString'
            : rawType === 'MULTILINESTRING'
              ? 'MultiLineString'
              : rawType === 'MULTIPOINT'
                ? 'MultiPoint'
                : spec.geom;
      await c.query(`DROP VIEW IF EXISTS layer.${spec.table}_latest`);
      await c.query(
        `ALTER TABLE layer.${spec.table}
         ALTER COLUMN geom TYPE geometry(${geomType}, 5181)
         USING CASE
           WHEN geom IS NULL THEN NULL
           ELSE ST_Transform(ST_SetSRID(geom, ${sourceSrid}), 5181)
         END`
      );
      await c.query(`
CREATE OR REPLACE VIEW layer.${spec.table}_latest AS
SELECT DISTINCT ON (
  COALESCE(NULLIF(btrim(sisul_name), ''), NULLIF(btrim(cons_code), ''), ogc_fid::text)
) *
FROM layer.${spec.table}
WHERE COALESCE(NULLIF(btrim(candidate), ''), '') <> '제외'
ORDER BY
  COALESCE(NULLIF(btrim(sisul_name), ''), NULLIF(btrim(cons_code), ''), ogc_fid::text),
  NULLIF(btrim(COALESCE(surv_date::text, '')), '') DESC NULLS LAST,
  ogc_fid DESC
`);
      console.log(`${spec.table}: ${sourceSrid}→5181`);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }

  const names = tables.flatMap((t) => [t.table, `${t.table}_latest`]);
  const catalog = await c.query(
    `SELECT f_table_name, srid, type
     FROM geometry_columns
     WHERE f_table_schema = 'layer'
       AND f_table_name = ANY($1::text[])
       AND f_geometry_column = 'geom'
     ORDER BY f_table_name`,
    [names]
  );
  console.log(JSON.stringify({ catalog: catalog.rows }, null, 2));
  const farm = await c.query(
    `SELECT sisul_name,
            ST_SRID(geom) AS srid,
            ST_AsText(ST_PointOnSurface(geom)) AS pt,
            ST_X(ST_Transform(ST_PointOnSurface(geom), 4326)) AS lon,
            ST_Y(ST_Transform(ST_PointOnSurface(geom), 4326)) AS lat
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
