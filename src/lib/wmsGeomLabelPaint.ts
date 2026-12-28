import type ImageLayer from 'ol/layer/Image';
import type ImageWMS from 'ol/source/ImageWMS';
import { buildWmsSplitSldUrl, fetchWmsSplitSldBodies } from '@/lib/wmsGeomLabelSld';

type WmsLayer = ImageLayer<ImageWMS>;

function hideWms(layer: WmsLayer): void {
  const source = layer.getSource();
  if (source && typeof source.updateParams === 'function') {
    source.updateParams({
      LAYERS: '',
      STYLES: '',
      CQL_FILTER: undefined,
      SLD: undefined,
      SLD_BODY: undefined,
    });
    const params = source.getParams() as Record<string, unknown>;
    delete params.SLD;
    delete params.SLD_BODY;
  }
  layer.setVisible(false);
}

/**
 * 묶음 WMS를 도형 장·라벨 장으로 나눠 그린다.
 * SLD 분리에 실패하면 도형 장에 원래 스타일(라벨 포함)을 쓰고 라벨 장은 끈다.
 */
export async function paintWmsGeomAndLabelLayers(opts: {
  geomLayer: WmsLayer;
  labelLayer: WmsLayer | null;
  layers: string[];
  styles: string[];
  workspace: string;
  cqlArr?: string[];
  extraParams?: Record<string, string | undefined>;
  /** 이전 요청이 나중에 끝나 새 그림을 덮지 않게 한다. */
  isStale?: () => boolean;
}): Promise<void> {
  const { geomLayer, labelLayer, workspace } = opts;
  const layers = opts.layers.map((n) => String(n ?? '').trim()).filter(Boolean);
  const styles = layers.map((n, i) => String(opts.styles[i] ?? n).trim() || n);
  if (opts.isStale?.()) return;
  if (layers.length === 0) {
    if (opts.isStale?.()) return;
    hideWms(geomLayer);
    if (labelLayer) hideWms(labelLayer);
    return;
  }

  const cqlArr = opts.cqlArr ?? layers.map(() => 'INCLUDE');
  const split = await fetchWmsSplitSldBodies(layers, styles);
  if (opts.isStale?.()) return;
  const extra = opts.extraParams ?? {};

  const apply = (
    layer: WmsLayer,
    paintLayers: string[],
    paintStyles: string[],
    paintCql: string[],
    sldUrl: string,
    fallbackStyles: boolean,
  ) => {
    const source = layer.getSource();
    if (!source || typeof source.updateParams !== 'function') return;
    const layersParam = paintLayers.map((n) => `${workspace}:${n}`).join(',');
    const stylesParam = paintStyles.join(',');
    const allInclude = paintCql.every((c) => c === 'INCLUDE');
    const cqlParam = allInclude ? '' : paintCql.join(';');
    const useSplit = Boolean(sldUrl);
    const params = source.getParams() as Record<string, string | undefined>;
    const same =
      layer.getVisible() &&
      params.LAYERS === layersParam &&
      (useSplit
        ? (params.STYLES ?? '') === '' && (params.SLD ?? '') === sldUrl && !(params.SLD_BODY ?? '')
        : fallbackStyles && params.STYLES === stylesParam && !(params.SLD ?? '') && !(params.SLD_BODY ?? '')) &&
      (params.CQL_FILTER ?? '') === cqlParam;
    if (same) {
      layer.setVisible(true);
      return;
    }
    source.updateParams({
      ...extra,
      LAYERS: layersParam,
      STYLES: useSplit ? '' : stylesParam,
      SLD: useSplit ? sldUrl : undefined,
      SLD_BODY: undefined,
      CQL_FILTER: allInclude ? undefined : cqlParam,
      TRANSPARENT: 'true',
    });
    const nextParams = source.getParams() as Record<string, unknown>;
    delete nextParams.SLD_BODY;
    if (!useSplit) delete nextParams.SLD;
    layer.setVisible(true);
  };

  if (split?.geomSldBody) {
    apply(geomLayer, layers, styles, cqlArr, buildWmsSplitSldUrl('geom', layers, styles), false);
  } else {
    apply(geomLayer, layers, styles, cqlArr, '', true);
  }

  if (!labelLayer) return;
  if (split?.hasLabel && split.labelSldBody && split.labelLayers.length > 0) {
    const allow = new Set(split.labelLayers.map((n) => n.toLowerCase()));
    const labelLayers: string[] = [];
    const labelStyles: string[] = [];
    const labelCql: string[] = [];
    for (let i = 0; i < layers.length; i++) {
      const name = layers[i]!;
      if (!allow.has(name.toLowerCase())) continue;
      labelLayers.push(name);
      labelStyles.push(styles[i] ?? name);
      labelCql.push(cqlArr[i] ?? 'INCLUDE');
    }
    apply(
      labelLayer,
      labelLayers,
      labelStyles,
      labelCql,
      buildWmsSplitSldUrl('label', labelLayers, labelStyles),
      false,
    );
  } else {
    hideWms(labelLayer);
  }
}
