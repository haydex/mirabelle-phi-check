import React from "react";
import { isRouteErrorResponse, useRouteError } from "react-router-dom";

import { CrashState, NotFoundState } from "@/components/ErrorState";
import { describeError } from "@/lib/describeError";
import { toErrorDetail } from "@/lib/notify";
import "./error-page.css";

/**
 * The router's last resort, for what AppLayout's own error boundary can't
 * catch: an error in AppLayout itself, or one in a route's loader.
 */
export default function ErrorPage() {
  const error = useRouteError();
  console.error("[ErrorPage]", describeError(error));

  if (isRouteErrorResponse(error) && error.status === 404) {
    return <NotFoundState />;
  }

  // The HTTP status, as under an error toast: never the server's reply or an
  // error's message, which can quote PHI. An ApiError's userMessage is written
  // for the curator.
  return (
    <CrashState message={error?.userMessage} detail={toErrorDetail(error)} />
  );
}
