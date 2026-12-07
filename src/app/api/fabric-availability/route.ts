import { NextRequest, NextResponse } from "next/server"
import { sdk } from "@lib/config"
import { validateSession } from "@lib/util/session-validation"

function logAxFailure(
  err: any,
  ids: { itemId?: string; configId?: string }
) {
  // Single structured line; pm2 logs carry no timestamps. Never log headers/keys.
  const body: string =
    typeof err?.details?.body === "string" ? err.details.body : ""
  const activityId = body.match(
    /activity\s*id["'\s:=]+([0-9a-f-]{8,})/i
  )?.[1]
  console.error(
    `${new Date().toISOString()} [fabric-availability] AX request failed ` +
      JSON.stringify({
        status: err?.status ?? null,
        itemId: ids.itemId ?? null,
        configId: ids.configId ?? null,
        message: String(err?.message ?? err).slice(0, 200),
        activityId: activityId ?? null,
        body: body.slice(0, 500),
      })
  )
}

export async function POST(request: NextRequest) {
  let ids: { itemId?: string; configId?: string } = {}
  try {
    const validation = await validateSession()
    if (!validation.isValid) {
      return NextResponse.json(
        { totalQty: null, error: "Unauthorized" },
        { status: 401 }
      )
    }

    if (!process.env.VILMERS_AX_API_KEY) {
      return NextResponse.json(
        { totalQty: null, error: "Stock check is not configured" },
        { status: 503 }
      )
    }

    let body: { itemId?: string; configId?: string }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json(
        { totalQty: null, error: "Invalid request body" },
        { status: 400 }
      )
    }

    const { itemId, configId } = body
    ids = { itemId, configId }
    if (!itemId || !configId) {
      return NextResponse.json(
        { totalQty: null, error: "Missing fabric identifiers" },
        { status: 400 }
      )
    }

    // AX expects 5-digit fabric line codes split as "XX-XXX" (e.g. "11149" -> "11-149").
    const axItemId = itemId.replace(/^(\d{2})(\d{3})$/, "$1-$2")

    const result = await sdk.materialAvailability.getAvailability({
      dataAreaId: "vilm",
      itemId: axItemId,
      configId,
    })

    return NextResponse.json({ totalQty: result.totalQty, error: null })
  } catch (err: any) {
    logAxFailure(err, ids)
    return NextResponse.json(
      { totalQty: null, error: "Stock unavailable" },
      { status: 502 }
    )
  }
}
