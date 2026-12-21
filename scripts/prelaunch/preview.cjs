// Local-only real application with synthetic API data. Never connects to production.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  { createRequire } = require("node:module");
(async () => {
  const root = path.resolve(__dirname, "../.."),
    src = path.join(root, "artifacts/football-training-board/src"),
    web = createRequire(path.join(src, "../package.json")),
    out = path.join(root, ".tools/prelaunch/app.js");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await createRequire(web.resolve("vite"))("esbuild").build({
    entryPoints: [path.join(__dirname, "entry.tsx")],
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    define: {
      "import.meta.env": '{"BASE_URL":"/","DEV":true,"VITE_API_URL":""}',
    },
    loader: { ".svg": "dataurl", ".png": "dataurl", ".css": "empty" },
    plugins: [
      {
        name: "fixture-api",
        setup(b) {
          b.onResolve({ filter: /\?url$/ }, () => ({
            path: "asset-url",
            namespace: "fixture-url",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture-url" }, () => ({
            contents: "export default " + JSON.stringify("/fixture-worker.mjs"),
            loader: "js",
          }));
          b.onResolve({ filter: /custom-fetch$/ }, () => ({
            path: path.join(__dirname, "fixtures.ts"),
          }));
        },
      },
    ],
    nodePaths: [
      path.join(src, "../node_modules"),
      path.join(root, "lib/api-zod/node_modules"),
    ],
    alias: {
      "@/hooks/use-auth": path.join(__dirname, "auth.ts"),
      "@workspace/api-zod": path.join(root, "lib/api-zod/src/index.ts"),
      "@": src,
    },
  });
  const assets = path.join(src, "../dist/public/assets");
  const html = fs.readFileSync(path.join(assets,"../index.html"),"utf8");
  const mainCss = [...html.matchAll(/href="(?:\/|\.\/)?assets\/([^"]+\.css)"/g)].map(match=>match[1]);
  const cssFiles = fs.readdirSync(assets).filter(name=>name.endsWith(".css"));
  const css = Buffer.concat([...new Set([...mainCss,...cssFiles])].map(name=>fs.readFileSync(path.join(assets,name))));
  // Exercise the actual attachment route, with a synthetic session and no DB.
  const apiRequire=createRequire(path.join(root,"artifacts/api-server/package.json"));
  const exportBundle=path.join(root,".tools/prelaunch/download-api.cjs");
  await createRequire(web.resolve("vite"))("esbuild").build({
    stdin:{contents:"export {default} from './artifacts/api-server/src/routes/export-downloads';",resolveDir:root,loader:"ts"},
    outfile:exportBundle,bundle:true,platform:"node",format:"cjs",packages:"external",
    plugins:[{name:"fixture-archive-limit",setup(b){b.onResolve({filter:/^\.\.\/lib\/player-archive$/},()=>({path:"archive-limit",namespace:"fixture-archive-limit"}));b.onLoad({filter:/.*/,namespace:"fixture-archive-limit"},()=>({contents:"export const archiveLimit=64*1024*1024;",loader:"js"}));}},{name:"fixture-auth",setup(b){b.onResolve({filter:/^\.\.\/lib\/auth$/},()=>({path:"auth",namespace:"fixture-auth"}));b.onLoad({filter:/.*/,namespace:"fixture-auth"},()=>({contents:"export function requireAuth(req,res,next){if(!req.session?.userId){res.status(401).json({error:'Not authenticated'});return;}next();}",loader:"js"}));}}],
    nodePaths:[path.join(root,"artifacts/api-server/node_modules")],
  });
  const Module=require("node:module").Module,compiled=new Module(exportBundle,module);compiled.filename=exportBundle;compiled.paths=[path.join(root,"artifacts/api-server/node_modules")];compiled._compile(fs.readFileSync(exportBundle,"utf8"),exportBundle);
  const downloadApp=apiRequire("express")();downloadApp.use((req,_res,next)=>{req.session=req.method==="POST"?{userId:1,clubId:999,role:"coach"}:{};next();});downloadApp.use("/api",compiled.exports.default);
  http
    .createServer((req, res) => {
      if (req.url.startsWith("/api/")) {
        if(req.url.startsWith("/api/export-downloads"))return downloadApp(req,res);
        if(req.url==="/api/club-backup"&&req.method==="GET"){
          res.statusCode=401;res.setHeader("Content-Type","application/json");
          return res.end(JSON.stringify({error:"Not authenticated"}));
        }
        res.statusCode = 403;
        return res.end("No real API in prelaunch fixture");
      }
      if (req.url === "/app.js") {
        res.setHeader("Content-Type", "application/javascript");
        return res.end(fs.readFileSync(out));
      }
      if (req.url === "/fixture-worker.mjs") {
        res.setHeader("Content-Type", "application/javascript");
        return res.end(fs.readFileSync(web.resolve("pdfjs-dist/build/pdf.worker.mjs")));
      }
      if (req.url === "/style.css") {
        res.setHeader("Content-Type", "text/css");
        return res.end(css);
      }
      res.setHeader("Content-Type", "text/html");
      res.end(
        '<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><title>FTB · Collaudo locale · dati simulati</title><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>',
      );
    })
    .listen(5203, "127.0.0.1", () =>
      console.log("Local synthetic app http://127.0.0.1:5203"),
    );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
