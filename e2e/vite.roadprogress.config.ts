import path from "node:path";
import base from "../frontend/vite.config";

const racine = path.resolve(__dirname, "../frontend");

export default {
  ...base,
  root: racine,
  server: { host: "127.0.0.1", port: 5241, strictPort: true, hmr: false },
  plugins: [...base.plugins ?? [], {
    name: "roadprogress-fixture-locale",
    transformIndexHtml(html: string) {
      return html.replace("/src/main.tsx", "/src/pages/roadprogress/RecetteNavigateur.fixture.tsx");
    },
  }],
};
