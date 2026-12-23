// Шард 8 из 10 набора features.suite.ts: npm test запускает шарды параллельно (база Postgres — см. features.suite.ts).
// Один тест: node --test --test-name-pattern '…' src/features-*.test.ts (или src/features.suite.ts целиком).
process.env.SPEC_TEST_SHARDS = '10';
process.env.SPEC_TEST_SHARD = '8';
await import('./features.suite.ts');
