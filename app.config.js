// Keep the development client separate from the installed release and its data.
module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'development') return config;

  return {
    ...config,
    name: 'NextGenYield Dev',
    scheme: 'nextgenyield-dev',
    android: {
      ...config.android,
      package: `${config.android.package}.dev`,
    },
  };
};
