// Novedu PROD by default. To test against DEV (dev.novedu.at), set both variables:
// the client ID belongs to the Entra app registration of the same stage.
// Read on use, because main.ts loads .env only after the imports.

export function getNoveduOrigin(): string {
  return process.env.NOVEDU_ORIGIN || "https://app.novedu.at";
}

/** Novedu's Entra app registration, which offers the `coding.access` permission. */
export function getNoveduClientId(): string {
  return process.env.NOVEDU_CLIENT_ID || "d36756ba-5d79-4809-8a01-896d02639a34";
}
