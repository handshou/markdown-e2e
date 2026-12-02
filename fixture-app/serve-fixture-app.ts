import { mkdtemp, readFile } from "node:fs/promises";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FIXTURE_SHOP_SWITCH_NAMES,
  readFixtureShopSwitch,
  resolveFixtureShopSwitchesDirectory,
} from "./fixture-shop-switch.ts";

export const FIXTURE_APP_DEFAULT_PORT = 4610;

const fixtureSiteDirectory = join(dirname(fileURLToPath(import.meta.url)), "site");

const fixtureSiteFileByRoute: Record<string, string> = {
  "/": "home.html",
  "/sign-in": "sign-in.html",
  "/account": "account.html",
  "/products": "products.html",
  "/basket": "basket.html",
  "/orders": "orders.html",
  "/import-orders": "import-orders.html",
  "/shop.js": "shop.js",
  "/shop.css": "shop.css",
};

const contentTypeByExtension: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
};

function resolveFixtureSiteFile(pathname: string): string | undefined {
  if (/^\/products\/[a-z-]+$/.test(pathname)) return "product.html";
  return fixtureSiteFileByRoute[pathname];
}

async function sendFixtureSiteFile(response: ServerResponse, fileName: string): Promise<void> {
  let body: Buffer;
  try {
    body = await readFile(join(fixtureSiteDirectory, fileName));
  } catch {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("Fixture app page could not be read");
    return;
  }
  const extension = fileName.split(".").pop() ?? "html";
  response.writeHead(200, {
    "content-type": contentTypeByExtension[extension] ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  response.end(body);
}

async function sendFixtureShopSwitches(
  response: ServerResponse,
  switchesDirectory: string,
): Promise<void> {
  const switches: Record<string, boolean> = {};
  for (const switchName of FIXTURE_SHOP_SWITCH_NAMES) {
    switches[switchName] = await readFixtureShopSwitch(switchesDirectory, switchName);
  }
  response.writeHead(200, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(switches));
}

export type RunningFixtureApp = {
  baseUrl: string;
  port: number;
  switchesDirectory: string;
  stop: () => Promise<void>;
};

export async function startFixtureAppServer(options: {
  port: number;
  switchesDirectory?: string;
}): Promise<RunningFixtureApp> {
  const switchesDirectory = resolveFixtureShopSwitchesDirectory(options.switchesDirectory);
  const server: Server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://fixture.invalid").pathname;
    if (pathname === "/switches.json") {
      void sendFixtureShopSwitches(response, switchesDirectory);
      return;
    }
    const fileName = resolveFixtureSiteFile(pathname);
    if (!fileName) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Fixture app page not found");
      return;
    }
    void sendFixtureSiteFile(response, fileName);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    switchesDirectory,
    stop: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export async function startFixtureAppServerWithOwnSwitches(): Promise<RunningFixtureApp> {
  return startFixtureAppServer({
    port: 0,
    switchesDirectory: await mkdtemp(join(tmpdir(), "fixture-shop-switches-")),
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.FIXTURE_APP_PORT ?? FIXTURE_APP_DEFAULT_PORT);
  const running = await startFixtureAppServer({ port });
  console.log(`Fixture shop is serving on ${running.baseUrl}`);
}
