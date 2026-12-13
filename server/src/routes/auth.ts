import express from "express";
import * as msal from "@azure/msal-node";
import { getUserDetails, isUserInGroup } from "../helpers/graphHelper.js";
import logger from "../helpers/logging.js";
import { isPlaygroundPath } from "../helpers/authHelper.js";
import { Database } from "@azure/cosmos";
import { getUserWithTan, storeLogin } from "../data/users.js";
import * as kv from "@azure/keyvault-secrets";
import { setTimeout } from "timers/promises";
import { failedTanDelayMs, TanAttemptLimiter } from "../helpers/tan.js";

async function create(pca: msal.ConfidentialClientApplication, cosmosDb: Database, kv: kv.SecretClient, tanKey: Buffer): Promise<express.Router | undefined> {
  const router = express.Router();

  const entraAdminGroupId = await kv.getSecret("ENTRA-ADMIN-GROUP-ID");
  if (!entraAdminGroupId || !entraAdminGroupId.value) {
    logger.error("Secret ENTRA-ADMIN-GROUP-ID not found in Key Vault");
    return;
  }

  // See helpers/tan.ts for why wrong TANs are delayed and capped.
  const tanAttempts = new TanAttemptLimiter(30, 60 * 1000);

  router.get("/login", async (req, res) => {
    if (isPlaygroundPath(req.query.returnTo)) {
      req.session.returnTo = req.query.returnTo;
    }
    // Set on every login, so that an abandoned agent login has no effect on the next one.
    // With a school login there is nothing to separate: logging in again just renews it.
    req.session.agentLogin = req.query.for === "agent" && req.session.loginMethod !== "school";

    const authCodeUrlParameters = {
      scopes: ["user.read"],
      redirectUri: `${process.env.CALLBACK_HOST ?? "http://localhost:8080"}/auth/callback`,
    };

    // Redirects to login page
    const response = await pca.getAuthCodeUrl(authCodeUrlParameters);
    res.redirect(response);
  });

  // Auth callback route
  router.get("/auth/callback", async (req, res) => {
    const tokenRequest: msal.AuthorizationCodeRequest = {
      code: req.query.code as string,
      scopes: ["user.read"],
      redirectUri: `${process.env.CALLBACK_HOST ?? "http://localhost:8080"}/auth/callback`,
    };

    const response = await pca.acquireTokenByCode(tokenRequest);

    if (req.session.agentLogin) {
      req.session.agentUserId = response.account?.homeAccountId;
      const returnTo = req.session.returnTo || "/main";
      delete req.session.agentLogin;
      delete req.session.returnTo;
      res.redirect(returnTo);
      return;
    }

    const user = await getUserDetails(pca, response.account?.homeAccountId!);

    req.session.loginMethod = "school";
    req.session.userId = response.account?.homeAccountId;
    req.session.accountName = response.account?.username;
    req.session.firstName = user.givenName;
    req.session.lastName = user.surname;
    req.session.isAdmin = await isUserInGroup(pca, response.account?.homeAccountId!, entraAdminGroupId.value!);
    req.session.save((err) => {
      if (err) {
        logger.error(err);
      }
    });

    await storeLogin(cosmosDb, {
      userId: req.session.userId!,
      accountName: req.session.accountName!,
      firstName: req.session.firstName!,
      lastName: req.session.lastName!
    });

    const redirectUrl = req.session.returnTo || "/main";
    delete req.session.returnTo; // Clear the returnTo value in the session
    res.redirect(redirectUrl);
  });

  router.get("/logout", (req, res) => {
    req.session.destroy((err) => {
      res.redirect("/");
    });
  });

  router.post("/loginWithTan", async (req, res) => {
    const attempt = tanAttempts.tryAcquire();
    if (attempt === undefined) {
      logger.warn("Too many failed TAN attempts, rejecting TAN login");
      await setTimeout(failedTanDelayMs());
      res.redirect("/?tanError=busy");
      return;
    }

    const loggedInUser = await getUserWithTan(cosmosDb, tanKey, String(req.body.tan ?? ""));
    if (!loggedInUser) {
      await setTimeout(failedTanDelayMs());
      res.redirect("/?tanError=wrong");
      return;
    }

    tanAttempts.release(attempt);

    req.session.loginMethod = "tan";
    req.session.userId = loggedInUser.userId;
    req.session.accountName = loggedInUser.accountName;
    req.session.firstName = loggedInUser.firstName;
    req.session.lastName = loggedInUser.lastName;
    req.session.isAdmin = false; // login with TAN does not support admin rights
    req.session.save((err) => {
      if (err) {
        logger.error(err);
      }
    });

    await storeLogin(cosmosDb, {
      userId: req.session.userId!,
      accountName: req.session.accountName!,
      firstName: req.session.firstName!,
      lastName: req.session.lastName!
    });

    res.redirect("/main");
  });

  router.post("/workAnonymously", async (req, res) => {
    req.session.loginMethod = "anonymous";
    req.session.userId = "~~anonymous~~";
    req.session.accountName = "anonymous";
    req.session.firstName = "Anonymous";
    req.session.lastName = "";
    req.session.isAdmin = false; // working anonymously does not support admin rights
    req.session.save((err) => {
      if (err) {
        logger.error(err);
      }
    });

    res.redirect("/main");
  });

  return router;
}

export default create;
