/**
 * Headers added to call-control fetches, including those made from the
 * service worker. Same-origin cookies are sent separately with
 * credentials: 'include'.
 *
 * The backend documents the exact service-worker auth mechanism in its PR.
 * Adjust this function when that lands (for example a bearer header).
 */
export function serviceWorkerAuthHeaders(): Record<string, string> {
  return {}
}
