import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import dotenv from "dotenv";
import {
  mountBaseSecurityMiddleware,
  mountApiRoutes,
  mountErrorHandler
} from "./server/createApiApp";

dotenv.config();

// Process-level safety safeguards to prevent crashes on network hiccups or unhandled promise failures
process.on("uncaughtException", (error: any) => {
  console.error("[Fail-Safe] Uncaught Exception caught safely:", error);
  const appPort = Number(process.env.PORT) || 3000;
  if (error && error.code === "EADDRINUSE" && (!error.port || Number(error.port) === appPort)) {
    console.error(
      `[Server Fatal] Port ${error.port || appPort} is already in use. Exiting to allow clean restart...`
    );
    process.exit(1);
  }
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[Fail-Safe] Unhandled Rejection caught safely at:", promise, "reason:", reason);
});

const resolveDistDir = (): string => {
  const candidates = [
    path.join(process.cwd(), "dist"),
    ...(typeof __dirname !== "undefined"
      ? [path.resolve(__dirname), path.resolve(__dirname, "../dist")]
      : [])
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, "index.html"))) {
        return dir;
      }
    } catch {
      // try next
    }
  }
  return path.join(process.cwd(), "dist");
};

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  mountBaseSecurityMiddleware(app);
  mountApiRoutes(app, { serverless: false });

  const distPath = resolveDistDir();
  const hasBuiltIndex = fs.existsSync(path.join(distPath, "index.html"));
  const runningCompiledServer =
    (typeof import.meta !== "undefined" && import.meta.url?.endsWith("server.mjs")) ||
    Boolean(process.argv[1] && (process.argv[1].endsWith("server.mjs") || process.argv[1].endsWith("server.cjs")));
  const useStaticProduction =
    hasBuiltIndex && (process.env.NODE_ENV === "production" || runningCompiledServer);

  if (!useStaticProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: true
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath, { index: "index.html" }));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distPath, "index.html");
      if (fs.existsSync(indexFile)) {
        return res.sendFile(indexFile);
      }
      return res.status(404).send("Production bundle not found. Run npm run build first.");
    });
  }

  mountErrorHandler(app);

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  server.on("error", (err: any) => {
    console.error("[Server Error]:", err);
    if (err && err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is in use. Exiting process for clean restart...`);
      process.exit(1);
    }
  });
}

startServer().catch((err) => {
  console.error("[Server Startup Fatal]:", err);
  process.exit(1);
});
