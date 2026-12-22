import pg from 'pg';

async function main() {
  const c = new pg.Client({
    host: '192.168.126.59',
    port: 5433,
    database: 'build_uj',
    user: 'build_uj',
    password: 'build_uj',
  });
  await c.connect();
  const deps = await c.query(`
    SELECT DISTINCT dependent_ns.nspname AS dep_schema,
           dependent_view.relname AS dep_view,
           source_table.relname AS src_table
    FROM pg_depend
    JOIN pg_rewrite ON pg_depend.objid = pg_rewrite.oid
    JOIN pg_class AS dependent_view ON pg_rewrite.ev_class = dependent_view.oid
    JOIN pg_class AS source_table ON pg_depend.refobjid = source_table.oid
    JOIN pg_namespace dependent_ns ON dependent_ns.oid = dependent_view.relnamespace
    JOIN pg_namespace source_ns ON source_ns.oid = source_table.relnamespace
    WHERE source_ns.nspname = 'layer'
      AND source_table.relname IN ('spf_creek','spf_bridge','spf_intake','spf_village','spf_farm','spf_drop')
      AND dependent_view.relname <> source_table.relname
    ORDER BY 3, 2
  `);
  console.log(JSON.stringify({ deps: deps.rows }, null, 2));
  await c.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
