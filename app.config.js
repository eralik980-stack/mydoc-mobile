// EXPO_BASE_URL — подпуть для GitHub Pages (например /mydoc-mobile). Для телефона и локального запуска пусто.
module.exports = ({ config }) => ({
  ...config,
  experiments: { ...config.experiments, baseUrl: process.env.EXPO_BASE_URL ?? '' },
});
