const { transformIgnorePatterns } = require("jest-expo/jest-preset");

module.exports = {
  preset: "jest-expo",
  // DiceBear ships ES modules only, so it is transformed like the React Native packages.
  transformIgnorePatterns: transformIgnorePatterns.map((p) =>
    p.replace("react-native|", "react-native|@dicebear|"),
  ),
  setupFilesAfterEnv: ["<rootDir>/test-utils/setup.tsx"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  // Screen tests render the whole route tree; a cold CI runner needs more than jest's 5s.
  testTimeout: 20000,
};
