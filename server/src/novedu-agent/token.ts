import * as msal from "@azure/msal-node";
import logger from "../helpers/logging.js";
import { getNoveduClientId } from "./config.js";

/** Resolves to undefined when the user has to log in again. */
export type GetNoveduToken = (userId: string) => Promise<string | undefined>;

// The school login already proves who the student is. Entra turns it into a token
// that only opens Novedu's coding activities, without asking the student anything.
// Never log the token.
export function createNoveduTokenSource(pca: msal.ConfidentialClientApplication): GetNoveduToken {
  return async (userId) => {
    // The cache lives in memory, so it is empty after a restart.
    const account = await pca.getTokenCache().getAccountByHomeId(userId);
    if (!account) return undefined;

    try {
      const result = await pca.acquireTokenSilent({
        account,
        scopes: [`api://${getNoveduClientId()}/coding.access`],
      });
      return result.accessToken;
    } catch (error) {
      if (!(error instanceof msal.InteractionRequiredAuthError)) throw error;
      // If this shows up for everybody, logging in again will not help: check that
      // Novedu's app registration still authorizes the playground.
      logger.warn({ code: error.errorCode, subError: error.subError }, "Entra gave no Novedu token");
      return undefined;
    }
  };
}
