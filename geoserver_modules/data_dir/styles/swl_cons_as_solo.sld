<?xml version="1.0" encoding="UTF-8"?>
<sld:StyledLayerDescriptor
    xmlns="http://www.opengis.net/sld"
    xmlns:sld="http://www.opengis.net/sld"
    xmlns:gml="http://www.opengis.net/gml"
    xmlns:ogc="http://www.opengis.net/ogc"
    version="1.0.0">

  <sld:NamedLayer>
    <sld:Name>Default Styler</sld:Name>

    <sld:UserStyle>
      <sld:Name>Default Styler</sld:Name>
      <sld:Title>swl_cons_as_solo</sld:Title>
      <sld:Abstract>하수 공사위치(개별) — swl_cons_as 와 동일(테두리만, 채우기 없음)</sld:Abstract>

      <sld:FeatureTypeStyle>
        <sld:Name>name</sld:Name>

        <sld:Rule>
          <sld:Name>Polygon</sld:Name>
          <sld:Title>swl_cons_as_solo</sld:Title>
          <sld:Abstract>면 채우기 없음 · 금색 테두리</sld:Abstract>

          <sld:PolygonSymbolizer>
            <!-- 면 채우기 비활성 — 본표 swl_cons_as 와 동일
            <sld:Fill>
              <sld:CssParameter name="fill">
                <ogc:Function name="strConcat">
                  <ogc:Literal>#</ogc:Literal>
                  <ogc:Function name="env">
                    <ogc:Literal>swl_cons_as_solo_fill</ogc:Literal>
                    <ogc:Literal>FFFF00</ogc:Literal>
                  </ogc:Function>
                </ogc:Function>
              </sld:CssParameter>
              <sld:CssParameter name="fill-opacity">
                <ogc:Function name="env">
                  <ogc:Literal>swl_cons_as_solo_fill_opacity</ogc:Literal>
                  <ogc:Literal>0.07</ogc:Literal>
                </ogc:Function>
              </sld:CssParameter>
            </sld:Fill>
            -->

            <sld:Stroke>
              <sld:CssParameter name="stroke">
                <ogc:Function name="strConcat">
                  <ogc:Literal>#</ogc:Literal>
                  <ogc:Function name="env">
                    <ogc:Literal>swl_cons_as_solo_stroke</ogc:Literal>
                    <ogc:Literal>FFD700</ogc:Literal>
                  </ogc:Function>
                </ogc:Function>
              </sld:CssParameter>
              <sld:CssParameter name="stroke-width">
                <ogc:Function name="env">
                  <ogc:Literal>swl_cons_as_solo_stroke_width</ogc:Literal>
                  <ogc:Literal>0.3</ogc:Literal>
                </ogc:Function>
              </sld:CssParameter>
            </sld:Stroke>
          </sld:PolygonSymbolizer>
        </sld:Rule>

      </sld:FeatureTypeStyle>
    </sld:UserStyle>
  </sld:NamedLayer>
</sld:StyledLayerDescriptor>
