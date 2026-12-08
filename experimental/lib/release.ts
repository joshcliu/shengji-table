// Vite embeds the same identifier in the client and server for each build.
declare const __SHENGJI_RELEASE__: string;
export const RELEASE_ID =
  typeof __SHENGJI_RELEASE__ === "undefined"
    ? "development"
    : __SHENGJI_RELEASE__;
export const RELEASE_HEADER = "X-Shengji-Release";
