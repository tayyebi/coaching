import { NextResponse } from "next/server";
import { findLandingByDomain } from "@/lib/landing";

/**
 * Authorises on-demand TLS for coach landing domains, for a reverse proxy in front of this
 * app that supports ACME on-demand issuance with an authorising callback (e.g. Caddy's
 * `on_demand_tls` `ask` option). Without such a check, the proxy would otherwise try to obtain
 * a certificate for any hostname pointed at this server, which is both an abuse vector and a
 * fast way to hit Let's Encrypt rate limits.
 *
 * 200 authorises, anything else refuses. No authentication: it discloses only whether a
 * domain is configured, which serving the landing page reveals anyway.
 */
export async function GET(request: Request) {
  const domain = new URL(request.url).searchParams.get("domain");
  if (!domain) return new NextResponse("missing domain", { status: 400 });

  const landing = await findLandingByDomain(domain);
  if (!landing) return new NextResponse("unknown domain", { status: 404 });

  return new NextResponse("ok", { status: 200 });
}
