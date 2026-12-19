import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, "../.env") });

console.log("[env] DATABASE_URL configured:", Boolean(process.env.DATABASE_URL));
console.log("[env] PORT =", process.env.PORT ?? "(default)");

const port = Number(process.env.PORT) || 3001;

const { ensurePlayerProfileSchema } = await import("./lib/player-profile-schema");
await ensurePlayerProfileSchema();
const { ensurePlayerClearanceStorage } = await import("./lib/player-clearance-storage");
await ensurePlayerClearanceStorage();
const { default: app } = await import("./app");

const { startWebPushDelivery } = await import('./lib/web-push');
startWebPushDelivery();

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
  void import("./lib/repair-generated-tournament-fixtures")
    .then(({repairGeneratedTournamentFixtures})=>repairGeneratedTournamentFixtures())
    .then(count=>console.log("[tournament repair] archived generated duplicates:",count))
    .catch(error=>console.error("[tournament repair] failed:",error instanceof Error?error.message:String(error)));
});
