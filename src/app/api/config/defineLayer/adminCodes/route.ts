import { NextRequest, NextResponse } from "next/server"
import { listDefineAdminCodes, type DefineAdminCodeKind } from "@/lib/defineLayerAdminCodes"

/** CODE:EMD·CODE:RI 한글화용 행정구역 이름표 */
export async function GET(request: NextRequest) {
  try {
    const kind = String(request.nextUrl.searchParams.get("kind") ?? "").trim().toLowerCase()
    if (kind !== "emd" && kind !== "ri") {
      return NextResponse.json(
        { success: false, error: "kind must be emd or ri" },
        { status: 400 }
      )
    }
    const data = await listDefineAdminCodes(kind as DefineAdminCodeKind)
    return NextResponse.json({ success: true, data })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
