import { getDefaultMapCenterFromFooter } from '@/service/configService';
import IntegratedEditorMapClient from './IntegratedEditorMapClient';

export const dynamic = 'force-dynamic';

export default async function IntegratedEditorPage() {
  const projectName = (process.env.GGNR_PROJECT ?? 'build_yy').trim() || 'build_yy';
  const defaultCenter = await getDefaultMapCenterFromFooter();
  return <IntegratedEditorMapClient projectName={projectName} defaultCenter={defaultCenter} />;
}
