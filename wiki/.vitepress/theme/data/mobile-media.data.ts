import fs from "node:fs";
import path from "node:path";

export interface MobileMediaManifest {
  app: string | null;
  server: string | null;
  player: string | null;
  library: string | null;
}

declare const data: MobileMediaManifest;
export { data };

const MOBILE_DIR = path.resolve(
  import.meta.dirname,
  "../../../public/screenshots/mobile",
);

function findAsset(baseName: string): string | null {
  for (const ext of ["png", "webp", "jpg", "jpeg"]) {
    const file = `${baseName}.${ext}`;
    if (fs.existsSync(path.join(MOBILE_DIR, file))) {
      return `/screenshots/mobile/${file}`;
    }
  }
  return null;
}

export default {
  watch: ["../../../public/screenshots/mobile/*"],
  load(): MobileMediaManifest {
    return {
      app: findAsset("android-app"),
      server: findAsset("android-server"),
      player: findAsset("android-player"),
      library: findAsset("android-library"),
    };
  },
};
