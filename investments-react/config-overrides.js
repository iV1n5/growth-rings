module.exports = function override(config) {
  // Fix MUI X Charts ESM imports with webpack 5 fullySpecified rule
  config.module.rules.push({
    test: /\.m?js/,
    resolve: {
      fullySpecified: false,
    },
  });
  return config;
};
