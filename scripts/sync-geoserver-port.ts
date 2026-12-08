/**
 * CLI: GEOSERVER_PORT 가 있으면 start.ini 포트를 맞춘다.
 * start-geoserver.bat / 수동 호출용. 값 없으면 no-op.
 */
import { syncGeoServerPortFromEnv } from '../src/lib/syncGeoServerPort';

const result = syncGeoServerPortFromEnv();
const tag = result.changed ? 'updated' : result.applied ? 'ok' : 'skip';
console.log(`[sync-geoserver-port] ${tag}: ${result.message}`);
process.exit(result.message.includes('쓰기 실패') || result.message.includes('읽기 실패') ? 1 : 0);
