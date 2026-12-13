import express from "express";
import cors from "cors";
import pinoHTTP from "pino-http";
import dotenv from "dotenv";
import * as identity from "@azure/identity";
import * as kv from "@azure/keyvault-secrets";
import { engine } from "express-handlebars";
import path from "path";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import { createProxyMiddleware } from 'http-proxy-middleware';

import { ensureAdmin, ensureAuthenticated, ensureAuthenticatedWithoutRedirect, getConfidentialClientApplication } from "./helpers/authHelper.js";
import { getSessionMiddleware } from "./helpers/sessionHelper.js";
import { getTanKey } from "./helpers/tan.js";
import logger from "./helpers/logging.js";
import home from "./routes/home.js";
import auth from "./routes/auth.js";
import { createCosmosClient, getDatabase } from "./helpers/cosmosHelper.js";
import { createUserRoutes, createMeRoute } from "./routes/users.js";
import { createAdminRoutes } from "./routes/admin.js";
import exercises from "./routes/exercises.js";
import github from "./routes/github.js";
import { createCSharpRoutes } from "./csharp/routes.js";
import { createNoveduActivitiesRouter, NOVEDU_ACTIVITIES_PATH } from "./novedu-agent/activities.js";
import { createNoveduAgentRouter, NOVEDU_AGENT_PATH } from "./novedu-agent/router.js";
import { createNoveduTokenSource } from "./novedu-agent/token.js";

const isDevelopment = process.env.NODE_ENV === "development";
logger.info({ configuration: isDevelopment ? "development" : "production" }, "Start configuration");

dotenv.config({
  path: ".env",
  debug: isDevelopment,
});

if (!process.env.KEY_VAULT_URL) {
  logger.error("Environment variable KEY_VAULT_URL is not set");
  process.exit(1);
}

const credential = new identity.DefaultAzureCredential();
const kvClient = new kv.SecretClient(process.env.KEY_VAULT_URL, credential);
const pca = await getConfidentialClientApplication(kvClient);
if (!pca) {
  logger.error("Failed to get MSAL ConfidentialClientApplication");
  process.exit(1);
}

const cosmosClient = await createCosmosClient(kvClient);
if (!cosmosClient) {
  logger.error("Failed to get CosmosClient");
  process.exit(1);
}

const cosmosDb = await getDatabase(cosmosClient, "tsweb");

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Health check with version number, e.g. to verify that a deployment has landed.
// Must stay above all middlewares so it works even if sessions or auth are broken.
const packageJson = JSON.parse(readFileSync(path.join(__dirname, "package.json"), "utf-8"));
app.get("/health", (_req, res) => {
  res.json({ status: "ok", version: packageJson.version });
});

app.engine("hbs", engine({
  extname: "hbs",
  defaultLayout: "layout",
  layoutsDir: path.join(__dirname, "views", "layouts"),
  partialsDir: path.join(__dirname, "views", "partials"),
  helpers: {
    or: function (a: any, b: any) {
      return a || b;
    }
  }
}));
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, 'views'));

// Keep this route before the global CORS middleware. Its custom API-key header
// is intentionally available only to same-origin browser requests.
app.use(NOVEDU_AGENT_PATH, createNoveduAgentRouter());

app.use(cors());

if (process.env.LOG_REQUESTS) {
  //app.use(pinoHTTP.default({ logger }));
}

const sessionMiddleware = await getSessionMiddleware(kvClient);
if (!sessionMiddleware) {
  logger.error("Failed to get session middleware");
  process.exit(1);
}
app.use(sessionMiddleware);

// Needs the session, and must stay before the global body parsers (see there).
app.use(NOVEDU_ACTIVITIES_PATH, createNoveduActivitiesRouter({ getToken: createNoveduTokenSource(pca) }));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const tanKey = await getTanKey(kvClient);
if (!tanKey) {
  logger.error("Failed to get TAN key");
  process.exit(1);
}

const authMiddleware = await auth(pca, cosmosDb, kvClient, tanKey);
if (!authMiddleware) {
  logger.error("Failed to get auth middleware");
  process.exit(1);
}

const ghPat = await kvClient.getSecret("GH-PAT");
if (!ghPat || !ghPat.value) {
  logger.error("Failed to get GitHub PAT");
  process.exit(1);
}

app.use("/", await home(cosmosDb));
app.use("/", express.static(path.join(__dirname, 'public')));
app.use("/", authMiddleware);
app.use("/me", createMeRoute(cosmosDb));
app.use("/admin", ensureAuthenticated, ensureAdmin, createAdminRoutes(cosmosDb));
app.use("/users", ensureAuthenticated, ensureAdmin, createUserRoutes(cosmosDb, ghPat.value, tanKey));
app.use("/exercises", ensureAuthenticated, ensureAdmin, await exercises(cosmosDb, kvClient));
app.use("/github", ensureAuthenticatedWithoutRedirect, await github(cosmosDb, kvClient));
app.use("/csharp", createCSharpRoutes(cosmosDb, ghPat.value));
// A bare /playground/ is a directory request, and the client web app answers
// those with a 301 to its own hostname. Following it would take the student off
// this origin, where /me, /github and the agent route do not exist. Asking for
// the index file by name keeps them here.
function indexInsteadOfDirectory(path: string): string {
  const [pathname, query] = path.split("?");
  if (pathname !== "/" && pathname !== "") {
    return path;
  }

  return query === undefined ? "/index.html" : `/index.html?${query}`;
}

const proxyMiddleware = createProxyMiddleware({
  target: `${process.env.PROXY_TARGET ?? "http://localhost:5173"}/playground`,
  changeOrigin: true,
  pathRewrite: indexInsteadOfDirectory,
  // No ws option: forwarding upgrades would also need
  // server.on("upgrade", proxyMiddleware.upgrade), and nothing behind this
  // proxy speaks websockets (the agent streams over SSE on its own route).
  on: {
    error: (err, req, res, target) => {
      logger.error({ err }, "Proxy Target could not be reached - Is the client server running?");
      if ('writeHead' in res) {
        res.writeHead(500, {
          'Content-Type': 'text/plain',
        });
        res.end('Something went wrong.');
      }
    }
  }
});

app.use('/playground', proxyMiddleware);

app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  logger.error(err);
  res.status(500).send();
});

process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught Exception');
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error({ reason, promise }, 'Unhandled Rejection');
});

const PORT = process.env["PORT"] || 8080;
app.listen(PORT, () => {
  logger.info({ PORT }, "Listening");
});
