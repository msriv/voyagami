const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// RevenueCat's JavaScript store (about 2 MB) only runs inside Expo Go, with a Test Store key.
// Every other bundle leaves it out, so installed builds do not load it.
const expoGoStore = (process.env.EXPO_PUBLIC_REVENUECAT_API_KEY ?? "").startsWith("test_");
config.resolver.resolveRequest = (context, name, platform) =>
  name === "@revenuecat/purchases-js-hybrid-mappings" && !expoGoStore
    ? { type: "empty" }
    : context.resolveRequest(context, name, platform);

module.exports = config;
