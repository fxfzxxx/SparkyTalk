/** app.json, plus the path the web version is served under (scripts/build-web.mjs). */
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, baseUrl: process.env.EXPO_WEB_BASE },
});
