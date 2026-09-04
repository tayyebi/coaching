import { redirect } from "next/navigation";

/**
 * The "check your email, or enter the code" UI now lives inline on /signin — it swaps in via
 * client state once a link/code has been sent, rather than navigating here. This route stays
 * only as `pages.verifyRequest`'s target for any Auth.js-internal flow that still redirects to
 * it with `redirect: true` (our own sign-in actions no longer do).
 */
export default function CheckEmailPage() {
  redirect("/signin");
}
