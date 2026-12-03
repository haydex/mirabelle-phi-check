const path = require("path");
const http = require("http");
const https = require("https");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const webpack = require("webpack");
const TerserPlugin = require("terser-webpack-plugin");

// Backend the dev server proxies /papi and /files to. Provided via .env files,
// loaded by bun (see `make serve ENV=...`). Only required when running the dev
// server (`webpack serve`); a plain build doesn't use the proxy.
const apiTarget = process.env.MIRA_API_TARGET;
const apiToken = process.env.MIRA_API_TOKEN;

// Reuse backend connections across the hundreds of frame requests a single
// exam load fires through the dev proxy; without an explicit keep-alive
// agent each proxied request can pay a fresh TCP (+TLS) handshake to the
// remote backend, which dominates load time on high-latency links.
//
// The pool must be generous and self-healing: http-proxy can strand an
// upstream socket when the browser aborts an in-flight request (which
// cornerstone does constantly while navigating exams), and a stranded socket
// occupies a pool slot indefinitely. With a small cap and no timeouts the
// pool eventually wedges and every proxied request hangs silently — for all
// browsers — until the dev server is restarted. `timeout` here plus
// `proxyTimeout` on the proxy entries reap such sockets instead.
const agentOptions = {
  keepAlive: true,
  maxSockets: 64,
  maxFreeSockets: 16,
  timeout: 120_000,
};
const proxyAgent = apiTarget?.startsWith("https")
  ? new https.Agent(agentOptions)
  : new http.Agent(agentOptions);

if (process.env.WEBPACK_SERVE === "true" && (!apiTarget || !apiToken)) {
  throw new Error(
    "Missing MIRA_API_TARGET / MIRA_API_TOKEN. Run via `make serve` (which loads " +
      ".env.<ENV> through bun --env-file), or copy .env.example to set them.",
  );
}

module.exports = (env, argv) => {
  // Mode comes from the `--mode` flag (see the start/build npm scripts); fall back
  // to development when running the dev server, production otherwise.
  const mode =
    argv.mode ||
    (process.env.WEBPACK_SERVE === "true" ? "development" : "production");
  const isProduction = mode === "production";

  return {
    mode,
    // Separate source maps in prod (debuggable, not inlined); fast rebuilds in dev.
    devtool: isProduction ? "source-map" : "eval-source-map",
    entry: "./src/index.js",
    output: {
      //path: path.resolve(__dirname, 'dist'),
      publicPath: "/mira/",
      //clean: true,
      filename: "bundle.js",
    },
    resolve: {
      extensions: [".jsx", "..."],
      fallback: {
        fs: false,
        tls: false,
        net: false,
        path: false,
        zlib: false,
        http: false,
        https: false,
        stream: false,
        crypto: false,
        // vtk.js's XML reader (reached from Cornerstone's mesh cache) builds on
        // xmlbuilder2, which since 4.x ships only its Node sources: they ask
        // for Node's url module to spell host names, which nothing here does.
        url: false,
      },
      // Allow "absolute" imports beginning with @
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    experiments: {
      asyncWebAssembly: true,
      // syncWebAssembly: true,
    },
    module: {
      rules: [
        {
          test: /\.glb$/i,
          type: "asset/resource",
          generator: { filename: "models/[name].[contenthash][ext]" },
        },
        {
          test: /\.(js|jsx)$/,
          exclude: [/node_modules/, /[\\/]vendor[\\/]/],
          use: {
            loader: "babel-loader",
          },
        },
        {
          test: /\.css$/,
          use: ["style-loader", "css-loader", "postcss-loader"],
        },
        {
          test: /\.wasm/,
          type: "asset/resource",
        },
        {
          // The PHI check's text reader (src/features/phi/textReading.js): its
          // engine, core and English data, under fixed names so the engine finds
          // the data beside them. After the .wasm rule, so its file names win.
          test: /[\\/]node_modules[\\/](tesseract\.js[\\/]dist[\\/]worker\.min\.js|tesseract\.js-core[\\/]tesseract-core-simd-lstm\.wasm\.js|@tesseract\.js-data[\\/]eng[\\/]4\.0\.0_best_int[\\/]eng\.traineddata\.gz)$/,
          type: "asset/resource",
          generator: { filename: "ocr/[name][ext]" },
        },
        {
          // FFmpeg's MPEG-2 video decoder as WebAssembly (vendor/libav, see
          // its README): its loader, engine and binary go out as they are,
          // for the worker in src/engine/video to fetch when an MPEG-2 video
          // is opened. After the .wasm rule, so its file names win.
          test: /[\\/]vendor[\\/]libav[\\/]libav-[^\\/]+\.(js|wasm)$/,
          type: "asset/resource",
          generator: { filename: "libav/[name][ext]" },
        },
        {
          test: /\.(png|jpe?g|gif|svg)$/i,
          use: [
            {
              loader: "file-loader",
              options: {
                name: "[name].[hash].[ext]",
                outputPath: "images",
              },
            },
          ],
        },
      ],
    },
    devServer: {
      // This computer only. The proxies below add the API token, so anyone who
      // could reach this port from the network could read exams without one.
      host: "localhost",
      open: ["/mira/"],
      client: {
        overlay: {
          // Keep the overlay for compile errors, but don't let runtime errors
          // (handled globally and surfaced as toasts) hijack the page.
          errors: true,
          warnings: false,
          runtimeErrors: false,
        },
      },
      historyApiFallback: {
        index: "/mira/index.html",
      },
      static: {
        directory: path.join(__dirname, "public"),
        publicPath: "/mira/",
      },
      headers: {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      },
      proxy: [
        {
          // /papi (POSDA API): auth header, no caching — API responses change.
          // Target + token come from the active .env file.
          context: ["/papi"],
          target: apiTarget,
          // Rewrite the Host header (and TLS SNI) to match the target. The
          // backend is name-based virtual hosting; it won't respond correctly if the Host header is wrong.
          changeOrigin: true,
          agent: proxyAgent,
          // Abort upstream requests that go silent (inactivity, not total
          // duration) so a hung connection releases its pool slot instead of
          // pinning it until the dev server restarts.
          proxyTimeout: 120_000,
          headers: { Authorization: `Bearer ${apiToken || ""}` },
          // The UAMS backend's cert chains to a CA that Node's bundled trust
          // store doesn't carry yet, so verification fails. This only affects
          // the dev server's own hop to the backend, so skip the check.
          secure: false,
          // Rewrite Host to the target so the backend's vhost/SNI matches,
          // instead of forwarding the dev server's own localhost:<port>.
          changeOrigin: true,
        },
        {
          // /files (nginx static DICOM files): same backend + auth, but mark
          // the responses long-lived so the browser's disk cache can serve
          // re-downloads of exams the in-app exam cache has evicted. The
          // paths are content-hashed, so a URL's bytes never change — safe to
          // cache aggressively.
          context: ["/files"],
          target: apiTarget,
          changeOrigin: true,
          agent: proxyAgent,
          proxyTimeout: 120_000,
          headers: { Authorization: `Bearer ${apiToken || ""}` },
          onProxyRes: (proxyRes) => {
            proxyRes.headers["cache-control"] =
              "public, max-age=604800, immutable";
          },
        },
      ],
      // historyApiFallback: true, // This helps with routing; ensure it's true if using React Router
      // compress: true,
    },
    optimization: {
      // Strip debug-level console calls from production bundles. console.warn /
      // console.error are kept (real error reporting). Some console.log calls
      // are arguably worth promoting to warn/error so they survive — that's a
      // follow-up; for now nothing at log/info/debug level ships to prod.
      minimizer: [
        new TerserPlugin({
          // FFmpeg's decoder (vendor/libav) goes out byte for byte as it was
          // built, with its licence text at its top.
          exclude: /^libav\//,
          terserOptions: {
            compress: { drop_console: ["log", "info", "debug"] },
          },
        }),
      ],
    },
    plugins: [
      new HtmlWebpackPlugin({
        template: "src/index.html",
      }),
      new webpack.DefinePlugin({
        // every `process.env.PUBLIC_URL` in your source becomes "/mira" (or whatever you set)
        "process.env.PUBLIC_URL": JSON.stringify("/mira"),
      }),
      new webpack.DefinePlugin({
        __COMMIT_HASH__: JSON.stringify(
          process.env.MIRABELLE_COMMIT || "unknown",
        ),
      }),
    ],
  };
};
