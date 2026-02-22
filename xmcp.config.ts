import { type XmcpConfig } from "xmcp";

const config: XmcpConfig = {
  http: true,
  stdio: true,
  paths: {
    tools: "./src/tools",
    prompts: false,
    resources: false,
  },
  bundler: (config) => {
    // Exclude native modules from the bundle
    config.externals = [
      "better-sqlite3",
    ];
    return config;
  },
};

export default config;
