const testMatch = [
  "**/tests/unit/**/*.test.js",
  "**/tests/integration/**/*.test.js",
  "**/tests/concurrency/**/*.test.js",
];

if (process.env.RUN_LIVE_MYSQL_TESTS === "true") {
  testMatch.push("**/tests/mysql/**/*.test.js");
}
if (process.env.RUN_LIVE_CHROMA_TESTS === "true") {
  testMatch.push("**/tests/chroma/**/*.test.js");
}
if (process.env.RUN_LIVE_AI_TESTS === "true") {
  testMatch.push("**/tests/ai/**/*.test.js");
}

export default {
  testEnvironment: "node",
  transform: {},
  testMatch,
  verbose: true,
};
